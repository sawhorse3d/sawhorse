//! Picking: what is under the cursor, as an entity the UI can highlight, select and erase.
//! Vertices beat edges, edges beat guides and dimension lines, and those beat surfaces
//! (within pixel radii converted to world units at each candidate's depth); anything hidden
//! behind a nearer surface is skipped.
//!
//! A guide point on an edge is never nearer the cursor than the edge, so by that order the
//! edge always wins over it (#212). The pick stays the edge, which is what a tool that works
//! on edges and faces needs there, and names the guide point beside it
//! ([`Picked::guide_point`]): Select and the Eraser take the point first
//! (`src/lib/guidePick.ts`). A vertex still beats a guide point.

use glam::DVec3;

use crate::geom::{PixelModel, Ray, ray_segment, ray_triangle};
use crate::scene::{Owner, OwnerKind, Scene, SurfaceRef};
use sawhorse_kernel::edges::{HIDDEN, SOFT};

/// Something the user can point at.
#[derive(Debug, Clone, Copy, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Entity {
    Vertex {
        owner: Owner,
        at: [f64; 3],
    },
    Edge {
        owner: Owner,
        a: [f64; 3],
        b: [f64; 3],
        /// Drawn by the user (sketch strokes, lines on faces): erasable.
        drawn: bool,
        /// Lane 15: soft (1), smooth (2) and hidden (4); absent when none.
        #[serde(default, skip_serializing_if = "is_zero")]
        flags: u8,
        /// Lane 23: the id of the curve the edge is a segment of (in its sketch, or on its
        /// solid), absent when none.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        curve: Option<u64>,
    },
    Face {
        object: u64,
        face: u64,
    },
    Region {
        sketch: u64,
        region: u64,
    },
    Guide {
        guide: u64,
    },
    Dimension {
        dimension: u64,
    },
    /// A whole solid (lane 12: what a click on a section cap picks).
    Object {
        object: u64,
    },
}

/// A plane frame, as the UI uses it to draw on a surface.
#[derive(Debug, Clone, Copy, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct Frame {
    pub origin: [f64; 3],
    pub normal: [f64; 3],
    pub u: [f64; 3],
    pub v: [f64; 3],
}

impl From<&sawhorse_kernel::plane::Plane> for Frame {
    fn from(p: &sawhorse_kernel::plane::Plane) -> Frame {
        Frame {
            origin: p.origin.to_array(),
            normal: p.normal.to_array(),
            u: p.u.to_array(),
            v: p.v.to_array(),
        }
    }
}

/// The surface under the cursor.
#[derive(Debug, Clone, Copy, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct SurfaceHit {
    pub at: SurfaceRef,
    pub frame: Frame,
    pub point: [f64; 3],
    /// Ray parameter of the hit.
    pub t: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct PickQuery {
    pub origin: [f64; 3],
    pub dir: [f64; 3],
    pub px: PixelModel,
    /// Radius for vertices, CSS pixels.
    #[serde(default = "default_point_px")]
    pub point_px: f64,
    /// Radius for edges, CSS pixels.
    #[serde(default = "default_edge_px")]
    pub edge_px: f64,
    /// Lane 15: pick soft and hidden edges too (the Eraser with Ctrl+Shift, to unsoften).
    #[serde(default)]
    pub soft: bool,
}

pub fn default_point_px() -> f64 {
    8.0
}
pub fn default_edge_px() -> f64 {
    5.0
}

#[derive(Debug, Clone, Copy, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct Picked {
    pub entity: Entity,
    /// The picked point (vertex position, closest point on the edge, surface hit).
    pub point: [f64; 3],
    /// The surface under the cursor, if any (even when an edge or vertex won).
    pub surface: Option<SurfaceHit>,
    /// #212: an edge won, and this guide point is in sight within the edge's own radius of
    /// the cursor; absent when there is none and when anything but an edge won.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub guide_point: Option<GuidePoint>,
}

/// A guide point under the cursor ([`Picked::guide_point`]).
#[derive(Debug, Clone, Copy, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct GuidePoint {
    pub guide: u64,
    pub point: [f64; 3],
}

/// Point `p` lies on segment `a`-`b` (within a nanometre).
pub fn seg_contains(a: DVec3, b: DVec3, p: DVec3) -> bool {
    let ab = b - a;
    let l2 = ab.length_squared();
    if l2 == 0.0 {
        return a.distance(p) <= 1e-9;
    }
    let t = ((p - a).dot(ab) / l2).clamp(0.0, 1.0);
    (a + ab * t).distance(p) <= 1e-9
}

/// Nearest surface hit along the ray.
pub fn surface_hit(scene: &Scene, ray: &Ray) -> Option<SurfaceHit> {
    let mut best: Option<(f64, usize)> = None;
    scene.tri_bvh.query(
        |b| b.hit_by(ray),
        |i| {
            let t = &scene.tris[i];
            if let Some(d) = ray_triangle(ray, t.p[0], t.p[1], t.p[2])
                && best.is_none_or(|(bd, _)| d < bd)
            {
                best = Some((d, t.surface));
            }
        },
    );
    best.map(|(t, s)| {
        let sf = &scene.surfaces[s];
        SurfaceHit {
            at: sf.at,
            frame: Frame::from(&sf.plane),
            point: ray.at(t).to_array(),
            t,
        }
    })
}

/// A candidate at ray parameter `t` is visible when no surface hit lies clearly in front of
/// it (a couple of pixels of depth slack, so points on the hit surface itself count).
///
/// A candidate lying on the plane of the surface the ray hits is never hidden by it: seen
/// obliquely, an edge of that very face can sit well behind the hit point along the ray
/// (lane 3, found by hand: the inner bottom edge of a bookshelf side in the iso view).
pub fn visible(px: &PixelModel, hit: Option<&SurfaceHit>, p: DVec3, t: f64) -> bool {
    match hit {
        None => true,
        Some(h) => {
            let n = DVec3::from_array(h.frame.normal);
            let o = DVec3::from_array(h.frame.origin);
            (p - o).dot(n).abs() <= 1e-7 || t <= h.t + 2.0 * px.at(p) + 1e-9
        }
    }
}

/// The edge or vertex candidates within `radius` pixels of the ray: (segment index, ray
/// parameter, segment parameter, pixel distance), visible ones only.
pub fn near_segments(
    scene: &Scene,
    ray: &Ray,
    px: &PixelModel,
    radius: f64,
    hit: Option<&SurfaceHit>,
) -> Vec<(usize, f64, f64, f64)> {
    let mut out = Vec::new();
    scene.seg_bvh.query(
        |b| b.near_ray(ray, px, radius),
        |i| {
            let s = &scene.segs[i];
            let (t, u) = ray_segment(ray, s.a, s.b);
            let p = s.a.lerp(s.b, u);
            let d = px.ray_px(ray, p);
            if d <= radius && visible(px, hit, p, t) {
                out.push((i, t, u, d));
            }
        },
    );
    out
}

/// Candidate (pixel distance `d`, ray parameter `t`) beats (`bd`, `bt`): clearly nearer the
/// cursor, or about as near and nearer the eye.
fn is_zero(x: &u8) -> bool {
    *x == 0
}

pub fn closer(d: f64, t: f64, bd: f64, bt: f64) -> bool {
    if (d - bd).abs() <= 0.25 {
        t < bt
    } else {
        d < bd
    }
}

/// #212: the guide point under the cursor: within `edge_px`, the reach guides have on a face
/// too, so an edge can be clicked a few pixels along from a point on it; the nearest one, and
/// on a tie the one nearer the eye. Only a point in sight counts, both past what the ray hits
/// and on a look straight at it: with the cursor just off a solid's outline the ray misses
/// the solid, and a point close by can still be behind it.
fn guide_point_at(
    scene: &Scene,
    ray: &Ray,
    q: &PickQuery,
    hit: Option<&SurfaceHit>,
) -> Option<GuidePoint> {
    let px = &q.px;
    let mut best: Option<(f64, f64, GuidePoint)> = None;
    for g in scene.guides.iter().filter(|g| g.dir == DVec3::ZERO) {
        let (d, t) = (px.ray_px(ray, g.point), ray.param(g.point));
        if d <= q.edge_px
            && t >= 0.0
            && best.is_none_or(|(bd, bt, _)| closer(d, t, bd, bt))
            && visible(px, hit, g.point, t)
            && in_sight(scene, ray, px, g.point)
        {
            let point = g.point.to_array();
            best = Some((d, t, GuidePoint { guide: g.id, point }));
        }
    }
    best.map(|(_, _, g)| g)
}

/// Whether `p` is visible on the eye's own ray through it (the cursor's is `ray`).
fn in_sight(scene: &Scene, ray: &Ray, px: &PixelModel, p: DVec3) -> bool {
    let own = if px.ortho {
        Ray::new(p - ray.dir * ray.param(p), ray.dir)
    } else {
        Ray::new(ray.origin, p - ray.origin)
    };
    own.is_none_or(|r| visible(px, surface_hit(scene, &r).as_ref(), p, r.param(p)))
}

pub fn pick(scene: &Scene, q: &PickQuery) -> Option<Picked> {
    let ray = Ray::new(DVec3::from_array(q.origin), DVec3::from_array(q.dir))?;
    let px = &q.px;
    let hit = surface_hit(scene, &ray);
    let mut near = near_segments(scene, &ray, px, q.point_px.max(q.edge_px), hit.as_ref());
    // Lane 15: soft and hidden edges are out of reach unless asked for.
    if !q.soft {
        near.retain(|&(i, ..)| scene.segs[i].flags & (SOFT | HIDDEN) == 0);
    }
    // Vertices first; on a tie (within a quarter pixel) the one nearer the eye wins.
    let mut best_v: Option<(f64, f64, DVec3, Owner)> = None;
    for &(i, _, _, _) in &near {
        let s = &scene.segs[i];
        for p in [s.a, s.b] {
            let d = px.ray_px(&ray, p);
            let t = ray.param(p);
            if d <= q.point_px
                && visible(px, hit.as_ref(), p, t)
                && best_v.is_none_or(|(bd, bt, _, _)| closer(d, t, bd, bt))
            {
                best_v = Some((d, t, p, s.owner));
            }
        }
    }
    if let Some((_, _, p, owner)) = best_v {
        return Some(Picked {
            entity: Entity::Vertex {
                owner,
                at: p.to_array(),
            },
            point: p.to_array(),
            surface: hit,
            guide_point: None,
        });
    }
    let best_e = near.iter().filter(|(_, _, _, d)| *d <= q.edge_px).fold(
        None,
        |best: Option<&(usize, f64, f64, f64)>, c| match best {
            Some(b) if !closer(c.3, c.1, b.3, b.1) => Some(b),
            _ => Some(c),
        },
    );
    if let Some(&(i, _, u, _)) = best_e {
        let s = &scene.segs[i];
        let entity = if s.owner.kind == OwnerKind::Guide {
            Entity::Guide { guide: s.owner.id }
        } else {
            Entity::Edge {
                owner: s.owner,
                a: s.a.to_array(),
                b: s.b.to_array(),
                drawn: s.drawn,
                flags: s.flags,
                curve: scene.curve_of(i).map(|c| c.id),
            }
        };
        return Some(Picked {
            entity,
            point: s.a.lerp(s.b, u).to_array(),
            surface: hit,
            guide_point: guide_point_at(scene, &ray, q, hit.as_ref()),
        });
    }
    // Guide lines and points, and dimension lines.
    let mut best_a: Option<(f64, Entity, DVec3)> = None;
    for g in &scene.guides {
        let (p, d) = if g.dir == DVec3::ZERO {
            (g.point, px.ray_px(&ray, g.point))
        } else {
            match crate::geom::line_line(g.point, g.dir, ray.origin, ray.dir) {
                Some((s, t)) if t >= 0.0 => {
                    let p = g.point + g.dir * s;
                    (p, px.ray_px(&ray, p))
                }
                _ => continue,
            }
        };
        if d <= q.edge_px
            && visible(px, hit.as_ref(), p, ray.param(p))
            && best_a.as_ref().is_none_or(|b| d < b.0)
        {
            best_a = Some((d, Entity::Guide { guide: g.id }, p));
        }
    }
    for &(id, a, b) in &scene.dims {
        let (t, u) = ray_segment(&ray, a, b);
        let p = a.lerp(b, u);
        let d = px.ray_px(&ray, p);
        if d <= q.edge_px && t >= 0.0 && best_a.as_ref().is_none_or(|bb| d < bb.0) {
            best_a = Some((d, Entity::Dimension { dimension: id }, p));
        }
    }
    if let Some((_, entity, p)) = best_a {
        return Some(Picked {
            entity,
            point: p.to_array(),
            surface: hit,
            guide_point: None,
        });
    }
    let h = hit?;
    let entity = match h.at {
        SurfaceRef::Face { object, face } => Entity::Face { object, face },
        SurfaceRef::Region { sketch, region } => Entity::Region { sketch, region },
        SurfaceRef::Cap { object, .. } => Entity::Object { object },
    };
    Some(Picked {
        entity,
        point: h.point,
        surface: Some(h),
        guide_point: None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use sawhorse_kernel::model::{Model, Op};

    fn boxed() -> Scene {
        let mut m = Model::with_ground_sketch();
        m.apply(&Op::AddRectangle {
            sketch: 1,
            x: 0.0,
            y: 0.0,
            w: 1.0,
            h: 1.0,
        })
        .unwrap();
        m.apply(&Op::Extrude {
            sketch: 1,
            region: 1,
            distance: 1.0,
        })
        .unwrap();
        m.apply(&Op::AddRectangle {
            sketch: 1,
            x: 2.0,
            y: 0.0,
            w: 1.0,
            h: 1.0,
        })
        .unwrap();
        Scene::build(&m)
    }

    /// Looking straight down from z = 10, 1 mm per pixel.
    fn down(x: f64, y: f64) -> PickQuery {
        PickQuery {
            origin: [x, y, 10.0],
            dir: [0.0, 0.0, -1.0],
            px: PixelModel {
                ortho: true,
                scale: 0.001,
                eye: [x, y, 10.0],
                forward: [0.0, 0.0, -1.0],
            },
            point_px: 8.0,
            edge_px: 5.0,
            soft: false,
        }
    }

    #[test]
    fn vertices_beat_edges_beat_faces() {
        let s = boxed();
        let p = pick(&s, &down(1.005, 1.004)).unwrap();
        assert!(
            matches!(p.entity, Entity::Vertex { at, .. } if at == [1.0, 1.0, 1.0]),
            "{p:?}"
        );
        let p = pick(&s, &down(0.5, 1.003)).unwrap();
        assert!(
            matches!(
                p.entity,
                Entity::Edge {
                    owner: Owner {
                        kind: OwnerKind::Object,
                        id: 1
                    },
                    drawn: false,
                    ..
                }
            ),
            "{p:?}"
        );
        let p = pick(&s, &down(0.5, 0.5)).unwrap();
        assert_eq!(p.entity, Entity::Face { object: 1, face: 2 });
        assert_eq!(p.point, [0.5, 0.5, 1.0]);
        let f = p.surface.unwrap();
        assert_eq!(f.frame.normal, [0.0, 0.0, 1.0]);
        // The ground rectangle is a sketch region with sketch edges.
        let p = pick(&s, &down(2.5, 0.5)).unwrap();
        assert!(matches!(p.entity, Entity::Region { sketch: 1, .. }));
        let p = pick(&s, &down(2.5, 0.002)).unwrap();
        assert!(matches!(
            p.entity,
            Entity::Edge {
                owner: Owner {
                    kind: OwnerKind::Sketch,
                    id: 1
                },
                drawn: true,
                ..
            }
        ));
        assert!(pick(&s, &down(5.0, 5.0)).is_none());
    }

    #[test]
    fn hidden_edges_are_not_picked() {
        let s = boxed();
        // The bottom edge y = 0, z = 0 seen from straight above is behind the top face's
        // edge at z = 1 (same screen position): the top edge wins.
        let p = pick(&s, &down(0.5, 0.0005)).unwrap();
        match p.entity {
            Entity::Edge { a, b, .. } => assert!(a[2] == 1.0 && b[2] == 1.0, "{p:?}"),
            other => panic!("{other:?}"),
        }
        // From below, the bottom face hides the top.
        let mut q = down(0.5, 0.5);
        q.origin = [0.5, 0.5, -10.0];
        q.dir = [0.0, 0.0, 1.0];
        q.px.eye = q.origin;
        q.px.forward = q.dir;
        assert_eq!(
            pick(&s, &q).unwrap().entity,
            Entity::Face { object: 1, face: 1 }
        );
    }
}
