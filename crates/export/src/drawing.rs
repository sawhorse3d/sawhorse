//! Line drawings of the model for drawing sheets (lane 12, ADR-0010): exact vector
//! hidden-line removal, section cuts honoured, with every visible line tied back to the
//! model points it came from (so dimensions placed on a drawing measure the model).
//!
//! **How a drawing is made.** Every edge of every visible solid, imported mesh and sketch
//! is clipped to the kept side of the active section planes that reach it (when the style's
//! section cuts are on), and so are the triangles of the faces, which hide things; the cuts'
//! caps join the triangles that hide, their outlines join the lines (as cut lines, drawn
//! heavier). The view maps every point to drawing coordinates `(x, y)` and a depth:
//!
//! - parallel (the orthographic standard views, and a scene's parallel camera): `x` and `y`
//!   are metres along the view's right and up directions, depth along the view direction;
//! - perspective: the projective map `(x, y, depth) = (s r.d / z, s u.d / z, -1 / z)` with
//!   `d` from the eye and `z = f.d`, which keeps lines straight and planes flat, so the same
//!   exact test works (the drawing is not to scale: sheets mark it NTS).
//!
//! In those coordinates an edge is hidden by a triangle exactly where it lies inside the
//! triangle's outline (a closed test: an edge on the outline counts as inside) and behind
//! its plane (by more than a depth tolerance, so a face never hides its own edges; for a
//! face seen almost edge-on the tolerance grows with its slope, #193; for a needle, in a
//! parallel view, with what rounding does to its plane, #221; in perspective the plane is the
//! triangle's in the model, mapped, #217; with a face within 2 mm of the eye, what is cut away
//! of the faces for being nearer than anything drawn hides too, #222). Both are linear
//! along the edge, so each triangle hides at most one interval of it; the union of those
//! intervals, found through a 2D BVH, is the hidden part, the rest is visible. No sampling,
//! no raster: a box drawn face-on is its four front edges, and in a three-quarter view its
//! nine visible edges, exactly.
//!
//! Profiles (silhouettes and the boundaries of open meshes) are marked so a drawing can
//! weigh them heavier; hidden parts can be kept as dashed lines. Deterministic: the lines
//! come in model order, and the drawing is hashed.

use glam::{DVec2, DVec3};
use sawhorse_inference::bvh::Bvh;
use sawhorse_inference::geom::Aabb;
use sawhorse_kernel::Model;
use sawhorse_kernel::hash::StableHasher;
use sawhorse_kernel::plane::Plane;

use crate::ExportError;

pub use sawhorse_kernel::paper::{CameraSpec, StdView};

/// What a drawing looks at.
#[derive(Debug, Clone, Copy, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ViewSource {
    Standard { view: StdView },
    Camera { camera: CameraSpec },
}

/// The view's frame: how model points become drawing coordinates.
#[derive(Debug, Clone, Copy, PartialEq, serde::Serialize)]
pub struct Frame {
    /// Parallel projection (drawing units are model metres).
    pub ortho: bool,
    pub right: [f64; 3],
    pub up: [f64; 3],
    /// The view direction (into the drawing).
    pub forward: [f64; 3],
    /// Perspective: the eye and the scale `s` (the eye's distance to its target, so things
    /// at the target come out at about their size).
    pub eye: [f64; 3],
    pub scale: f64,
}

/// Perspective: nothing nearer the eye than this is drawn (metres).
const NEAR: f64 = 1e-3;

/// Perspective: with a face nearer the eye than this, in any direction, what [`NEAR`] cuts away
/// of the faces hides too (metres; see [`Cone`]). With none, that hides only what is more than
/// 60 degrees off the middle of the view, and is left out.
const BESIDE: f64 = 2.0 * NEAR;

/// Perspective: the size the tolerances are taken from is at most this many times the frame's
/// scale, which is a point seen 89.4 degrees off the middle of the view. What passes the eye
/// `d` metres to the side reaches `d / NEAR` times the scale, off any picture, and tolerances
/// taken from there left out edges a hand long across a hall (#217).
const WIDE: f64 = 100.0;

impl Frame {
    /// The frame for a view source.
    pub fn of(source: &ViewSource) -> Result<Frame, ExportError> {
        let (forward, up, ortho, eye, scale) = match source {
            ViewSource::Standard { view } => {
                let (f, u) = view.axes();
                (f, u, true, DVec3::ZERO, 1.0)
            }
            ViewSource::Camera { camera } => {
                let eye = DVec3::from_array(camera.eye);
                let target = DVec3::from_array(camera.target);
                let f = (target - eye).normalize_or_zero();
                if f == DVec3::ZERO || !f.is_finite() {
                    return Err(ExportError::BadView(
                        "the camera's eye and target are the same point".into(),
                    ));
                }
                (
                    f,
                    DVec3::from_array(camera.up),
                    camera.parallel,
                    eye,
                    eye.distance(target),
                )
            }
        };
        let right = forward.cross(up).normalize_or_zero();
        if right == DVec3::ZERO || !right.is_finite() {
            return Err(ExportError::BadView(
                "the camera's up is along its view".into(),
            ));
        }
        let up = right.cross(forward);
        Ok(Frame {
            ortho,
            right: right.to_array(),
            up: up.to_array(),
            forward: forward.to_array(),
            eye: eye.to_array(),
            scale,
        })
    }

    fn r(&self) -> DVec3 {
        DVec3::from_array(self.right)
    }
    fn u(&self) -> DVec3 {
        DVec3::from_array(self.up)
    }
    fn f(&self) -> DVec3 {
        DVec3::from_array(self.forward)
    }
    fn e(&self) -> DVec3 {
        DVec3::from_array(self.eye)
    }

    /// Drawing coordinates and depth of a model point (`None`: behind the eye).
    pub fn project(&self, p: DVec3) -> Option<DVec3> {
        if self.ortho {
            return Some(DVec3::new(
                p.dot(self.r()),
                p.dot(self.u()),
                p.dot(self.f()),
            ));
        }
        let d = p - self.e();
        let z = d.dot(self.f());
        if z < NEAR * 0.5 {
            return None;
        }
        Some(DVec3::new(
            self.scale * d.dot(self.r()) / z,
            self.scale * d.dot(self.u()) / z,
            -1.0 / z,
        ))
    }

    /// The model point at drawing coordinates and depth (the inverse of [`Frame::project`]).
    pub fn unproject(&self, q: DVec3) -> DVec3 {
        if self.ortho {
            return self.r() * q.x + self.u() * q.y + self.f() * q.z;
        }
        let z = -1.0 / q.z;
        self.e()
            + self.f() * z
            + self.r() * (q.x * z / self.scale)
            + self.u() * (q.y * z / self.scale)
    }

    /// Perspective: the depth plane of the model triangle `t` (as [`Tri2`] holds it), and how
    /// far off it can be, as a share of the depth at a point. `None`: the eye is in the
    /// triangle's plane, and it hides nothing.
    ///
    /// Worked out in the model and not from the corners on the drawing (#217). A corner cut
    /// off at the near plane has depth -1000, right to 1e-13, and solving for the plane
    /// multiplies that by the triangle's length over its height on the drawing, thousands for
    /// a wall beside the eye: at the far end more than the depth tolerance, so that the
    /// triangle hid its own edge.
    ///
    /// How far off: a point `z` in front of the eye and `g` behind the plane, itself `d` from
    /// the eye, is `g / (z d)` behind it in depth. Projecting the point, cutting its edge and
    /// working out `n`, `d` and the depth put `g` off by less than 64 units in the last place
    /// of the largest coordinate; the normal of a needle can miss its own corners by more,
    /// which is measured. So `g` is right to `off`, for a room under a ten-millionth of a
    /// micrometre, and the depth to `off / d` of itself.
    fn depth_plane(&self, t: &[DVec3; 3]) -> Option<([f64; 3], f64)> {
        let n = (t[1] - t[0]).cross(t[2] - t[0]).normalize_or_zero();
        let d = n.dot(t[0] - self.e());
        let largest = t.iter().fold(self.e().abs(), |m, p| m.max(p.abs()));
        let missed = t.iter().map(|p| n.dot(*p - t[0]).abs());
        let off = missed.fold(0.0, f64::max) + 64.0 * f64::EPSILON * largest.max_element();
        let c = n / -d;
        let plane = [
            c.dot(self.f()),
            c.dot(self.r()) / self.scale,
            c.dot(self.u()) / self.scale,
        ];
        (d.abs() > off).then_some((plane, off / d.abs()))
    }

    /// The [`Cone`] of the model triangle `t`, all or a piece of `whole`, whose depth plane is
    /// `(depth, off)`. `None`: the near plane cuts nothing off it, or all of it is behind the
    /// eye.
    fn cone(
        &self,
        t: &[DVec3; 3],
        whole: &[DVec3; 3],
        (depth, off): ([f64; 3], f64),
    ) -> Option<Cone> {
        let v = t.map(|p| p - self.e());
        let z = v.map(|v| v.dot(self.f()));
        if z.iter().all(|z| *z >= NEAR) || z.iter().all(|z| *z <= 0.0) {
            return None;
        }
        let n = (whole[1] - whole[0]).cross(whole[2] - whole[0]);
        let side = n.dot(whole[0] - self.e()).signum();
        let mut c = Cone {
            sides: [[0.0; 3]; 3],
            min: DVec2::INFINITY,
            max: DVec2::NEG_INFINITY,
            depth,
            off,
        };
        for i in 0..3 {
            let j = (i + 1) % 3;
            let n = v[i].cross(v[j]) * side;
            c.sides[i] = [
                n.dot(self.f()),
                n.dot(self.r()) / self.scale,
                n.dot(self.u()) / self.scale,
            ];
            if z[i] > 0.0 {
                let q = DVec2::new(v[i].dot(self.r()), v[i].dot(self.u())) * (self.scale / z[i]);
                (c.min, c.max) = (c.min.min(q), c.max.max(q));
            }
            // A side that runs past the eye has no end on the drawing, the way it goes.
            if (z[i] > 0.0) != (z[j] > 0.0) {
                let p = v[i].lerp(v[j], z[i] / (z[i] - z[j]));
                let least = |x: f64| {
                    if x < 1e-9 {
                        -f64::INFINITY
                    } else {
                        f64::INFINITY
                    }
                };
                let (x, y) = (p.dot(self.r()), p.dot(self.u()));
                c.min = c.min.min(DVec2::new(least(x), least(y)));
                c.max = c.max.max(-DVec2::new(least(-x), least(-y)));
            }
        }
        Some(c)
    }

    /// The view plane's coordinates of a model point, metres (what a dimension measures):
    /// along right and up, whatever the projection.
    pub fn plane_xy(&self, p: DVec3) -> DVec2 {
        DVec2::new(p.dot(self.r()), p.dot(self.u()))
    }
}

/// What a line of a drawing is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "snake_case")]
pub enum LineKind {
    Edge,
    /// A silhouette or an open boundary: drawn heavier.
    Profile,
    /// Where a section plane cuts a solid.
    Cut,
    /// Hidden by something in front (when asked for): drawn dashed.
    Hidden,
}

/// A line of a drawing: its ends in drawing coordinates and the model points they are.
#[derive(Debug, Clone, Copy, PartialEq, serde::Serialize)]
pub struct Line {
    pub a: [f64; 2],
    pub b: [f64; 2],
    pub a3: [f64; 3],
    pub b3: [f64; 3],
    pub kind: LineKind,
    /// The solid's edge it is part of, when it is one (see [`Drawing::anchor`]).
    #[serde(skip)]
    pub src: Option<LineSrc>,
}

/// Where a line lies on a solid's edge: the edge (an index into [`Drawing::edges`]) and
/// how far along it the line's ends are, 0 at the edge's first corner, 1 at its second.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct LineSrc {
    pub edge: usize,
    pub ta: f64,
    pub tb: f64,
}

/// An edge of a solid, named so that it can be found again after the solid is edited: the
/// solid and the persistent ids of the faces at each of its corners.
#[derive(Debug, Clone, PartialEq)]
pub struct EdgeRef {
    pub object: u64,
    pub a: Vec<u64>,
    pub b: Vec<u64>,
}

/// A filled area (a section cap): rings in drawing coordinates, outer first, filled even-odd.
/// Every ring has three points or more. In perspective a ring cut off at the eye's near plane
/// runs along it from piece to piece (see [`clip_cap`]).
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct Fill {
    pub rings: Vec<Vec<[f64; 2]>>,
}

/// A drawing (see the module docs).
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct Drawing {
    pub frame: Frame,
    pub lines: Vec<Line>,
    pub fills: Vec<Fill>,
    /// `[x0, y0, x1, y1]` of everything drawn (`None`: nothing).
    pub bounds: Option<[f64; 4]>,
    pub hash: String,
    /// The solids' edges the lines are part of (see [`Line::src`]).
    #[serde(skip)]
    pub edges: Vec<EdgeRef>,
    /// Perspective: a line or a fill drawn here was cut off just in front of the eye, where it
    /// runs on past it (#216). There it is far off to the side of any picture, and so are
    /// `bounds`. Not part of the hash.
    #[serde(skip)]
    pub past_eye: bool,
}

impl Drawing {
    /// Where model point `p` on `line` sits on the model, as an anchor that follows the
    /// solid's edits (`None`: the line is no solid's edge: a sketch, an imported mesh, a
    /// section cut).
    pub fn anchor(&self, line: &Line, p: [f64; 3]) -> Option<sawhorse_kernel::sheets::ModelAnchor> {
        let src = line.src?;
        let e = self.edges.get(src.edge)?;
        let (a, b) = (DVec3::from_array(line.a3), DVec3::from_array(line.b3));
        let d = b - a;
        let s = if d.length_squared() > 0.0 {
            ((DVec3::from_array(p) - a).dot(d) / d.length_squared()).clamp(0.0, 1.0)
        } else {
            0.0
        };
        let t = (src.ta + (src.tb - src.ta) * s).clamp(0.0, 1.0);
        Some(sawhorse_kernel::sheets::ModelAnchor::on_edge(
            e.object, &e.a, &e.b, t,
        ))
    }
}

/// What to draw besides the visible lines.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, serde::Serialize, serde::Deserialize)]
pub struct DrawOptions {
    /// Keep the hidden parts of edges, as [`LineKind::Hidden`].
    #[serde(default)]
    pub hidden: bool,
}

/// An edge to draw: model points, the outward normals of the faces at it (zero: none), and
/// its kind before visibility.
struct Edge3 {
    a: DVec3,
    b: DVec3,
    normals: [DVec3; 2],
    cut: bool,
    /// A solid's soft edge (lane 23b): drawn only where it is the outline of the surface
    /// (`crate::soft_outline`), as SketchUp's elevations draw a softened cylinder.
    soft: bool,
    /// A solid's edge: its index in [`Picture::refs`] and where `a` and `b` are along it.
    src: Option<(usize, f64, f64)>,
    /// Perspective: whether `a` and `b` are where the eye's near plane cut it off.
    cut_off: [bool; 2],
}

/// The kept side of a plane: `(p - origin) . normal >= 0`.
type Keep = (DVec3, DVec3);

fn clip_polygon(ring: &[DVec3], planes: &[Keep]) -> Vec<DVec3> {
    let mut out = ring.to_vec();
    for (o, n) in planes {
        let pts = std::mem::take(&mut out);
        for i in 0..pts.len() {
            let (p, q) = (pts[i], pts[(i + 1) % pts.len()]);
            let (dp, dq) = ((p - *o).dot(*n), (q - *o).dot(*n));
            if dp >= 0.0 {
                out.push(p);
            }
            if (dp >= 0.0) != (dq >= 0.0) {
                out.push(p + (q - p) * (dp / (dp - dq)));
            }
        }
    }
    out
}

/// A cap's rings (outer first) on the kept side of `plane`; `None` when none of the cap is.
///
/// [`clip_polygon`] is right here though the rings are not convex: it swaps each stretch of a
/// ring behind the plane for the straight line along the plane between where it left and where
/// it came back, which changes neither what the ring goes round on the kept side nor anything
/// even-odd filling shows. A ring cut in several pieces stays one ring, its pieces joined along
/// the plane by lines that run both ways and enclose nothing; a hole cut through opens onto
/// the plane, where its line and the outer ring's lie on each other.
///
/// A ring that only touches the plane encloses nothing in front of it, so it goes, and the
/// whole cap with its outer ring: a hole left alone would be filled.
fn clip_cap(rings: &[Vec<DVec3>], plane: Keep) -> Option<Vec<Vec<DVec3>>> {
    let (o, n) = plane;
    let clip = |r: &Vec<DVec3>| {
        r.iter()
            .any(|p| (*p - o).dot(n) > 0.0)
            .then(|| clip_polygon(r, &[plane]))
    };
    let (outer, holes) = rings.split_first()?;
    let outer = clip(outer)?;
    Some(
        std::iter::once(outer)
            .chain(holes.iter().filter_map(clip))
            .collect(),
    )
}

fn clip_segment(a: DVec3, b: DVec3, planes: &[Keep]) -> Option<(DVec3, DVec3)> {
    clip_params(a, b, planes).map(|(t0, t1)| (a.lerp(b, t0), a.lerp(b, t1)))
}

/// The part of the segment `a b` on the kept side of every plane, as parameters along it.
pub(crate) fn clip_params(a: DVec3, b: DVec3, planes: &[Keep]) -> Option<(f64, f64)> {
    let (mut t0, mut t1) = (0.0f64, 1.0f64);
    for (o, n) in planes {
        let (da, db) = ((a - *o).dot(*n), (b - *o).dot(*n));
        if da < 0.0 && db < 0.0 {
            return None;
        }
        if da < 0.0 || db < 0.0 {
            let t = da / (da - db);
            if da < 0.0 {
                t0 = t0.max(t);
            } else {
                t1 = t1.min(t);
            }
        }
    }
    (t1 - t0 > 1e-12).then_some((t0, t1))
}

/// Everything a view of `model` draws: triangles that hide (model points), each with the whole
/// triangle a section cut it from (or itself), edges, and the section caps facing the eye
/// (model points, rings).
struct Picture {
    tris: Vec<([DVec3; 3], [DVec3; 3])>,
    edges: Vec<Edge3>,
    caps: Vec<Vec<Vec<DVec3>>>,
    refs: Vec<EdgeRef>,
}

fn gather(model: &Model, frame: &Frame) -> Result<Picture, ExportError> {
    let cuts = model.style().is_none_or(|s| s.section_cuts);
    let fill = model.style().is_none_or(|s| s.section_fill);
    let planes_over = |parent: Option<sawhorse_kernel::ids::NodeId>| -> Vec<Keep> {
        if !cuts {
            return Vec::new();
        }
        model
            .active_sections_over(parent)
            .into_iter()
            .filter_map(|id| model.section(id))
            .map(|s| (s.origin, s.normal))
            .collect()
    };
    let mut pic = Picture {
        tris: Vec::new(),
        edges: Vec::new(),
        caps: Vec::new(),
        refs: Vec::new(),
    };
    let add_tri = |pic: &mut Picture, t: [DVec3; 3], clip: &[Keep]| {
        if clip.is_empty()
            || t.iter()
                .all(|p| clip.iter().all(|(o, n)| (*p - *o).dot(*n) >= 0.0))
        {
            pic.tris.push((t, t));
            return;
        }
        let poly = clip_polygon(&t, clip);
        for k in 1..poly.len().saturating_sub(1) {
            pic.tris.push(([poly[0], poly[k], poly[k + 1]], t));
        }
    };
    for (id, o) in model.objects() {
        if !model.is_visible(id) {
            continue;
        }
        let clip = planes_over(o.membership().parent);
        let (pts, ts, _) = crate::solid_triangles(o)?;
        for t in &ts {
            add_tri(&mut pic, t.map(|i| pts[i as usize]), &clip);
        }
        let b = o.brep();
        let normal_of = |he: Option<sawhorse_kernel::ids::HalfEdgeId>| {
            he.and_then(|h| b.half_edge(h))
                .and_then(|h| b.lp(h.lp))
                .and_then(|l| b.face(l.face))
                .map_or(DVec3::ZERO, |f| f.plane.normal)
        };
        let corners = b.corner_face_ids();
        let faces_at = |v| corners.get(&v).cloned().unwrap_or_default();
        for (e, edge) in b.edges() {
            // Lane 23b: hidden edges are not drawn; soft ones only as the outline (draw()).
            let flags = o.flags_of(e);
            if flags & sawhorse_kernel::edges::HIDDEN != 0 {
                continue;
            }
            let (p, q) = b.edge_points(e);
            if let Some((t0, t1)) = clip_params(p, q, &clip) {
                let src = b.half_edge(edge.he).map(|h| {
                    pic.refs.push(EdgeRef {
                        object: id,
                        a: faces_at(h.origin),
                        b: faces_at(b.dest(edge.he)),
                    });
                    (pic.refs.len() - 1, t0, t1)
                });
                pic.edges.push(Edge3 {
                    a: p.lerp(q, t0),
                    b: p.lerp(q, t1),
                    normals: [normal_of(Some(edge.he)), normal_of(edge.twin)],
                    cut: false,
                    soft: flags & sawhorse_kernel::edges::SOFT != 0,
                    src,
                    cut_off: [false; 2],
                });
            }
        }
    }
    for (id, m) in model.meshes() {
        if !model.is_mesh_visible(id) {
            continue;
        }
        let clip = planes_over(m.member.parent);
        let (ts, _) = m.triangles();
        for t in &ts {
            add_tri(&mut pic, t.map(|i| m.positions[i as usize]), &clip);
        }
        let mut seen = std::collections::BTreeSet::new();
        let mut push = |pic: &mut Picture, a: u32, b: u32| {
            // Lane 23b: a mesh's soft and hidden edges are left out, as SVG drawings do (a
            // mesh edge carries no face normals to find an outline by).
            let flagged = m.flags_between(a, b)
                & (sawhorse_kernel::edges::SOFT | sawhorse_kernel::edges::HIDDEN)
                != 0;
            if seen.insert((a.min(b), a.max(b)))
                && !flagged
                && let Some((p, q)) =
                    clip_segment(m.positions[a as usize], m.positions[b as usize], &clip)
            {
                pic.edges.push(Edge3 {
                    a: p,
                    b: q,
                    normals: [DVec3::ZERO; 2],
                    cut: false,
                    soft: false,
                    src: None,
                    cut_off: [false; 2],
                });
            }
        };
        for r in m.faces.iter().flatten() {
            for k in 0..r.len() {
                push(&mut pic, r[k], r[(k + 1) % r.len()]);
            }
        }
        for l in &m.lines {
            push(&mut pic, l[0], l[1]);
        }
    }
    for sid in model.sketch_ids() {
        if !model.is_sketch_visible(sid) {
            continue;
        }
        let Some(s) = model.sketch(sid) else {
            continue;
        };
        let clip = planes_over(
            model
                .sketch_parent(sid)
                .map(sawhorse_kernel::ids::from_public),
        );
        let plane: Plane = *s.plane();
        for (_, [a, b]) in s.edges() {
            if let (Some(p), Some(q)) = (s.vertex(a), s.vertex(b))
                && let Some((p, q)) = clip_segment(plane.to_world(p), plane.to_world(q), &clip)
            {
                pic.edges.push(Edge3 {
                    a: p,
                    b: q,
                    normals: [DVec3::ZERO; 2],
                    cut: false,
                    soft: false,
                    src: None,
                    cut_off: [false; 2],
                });
            }
        }
    }
    if cuts {
        for (id, s) in model.sections() {
            if !s.active {
                continue;
            }
            let cut = model
                .section_cut(id)
                .map_err(|e| ExportError::BadView(e.to_string()))?;
            let (pos, tris) = cut.triangles();
            for t in &tris {
                let t = t.map(|i| pos[i as usize]);
                pic.tris.push((t, t));
            }
            for [a, b] in &cut.outline {
                pic.edges.push(Edge3 {
                    a: cut.to_world(*a),
                    b: cut.to_world(*b),
                    normals: [DVec3::ZERO; 2],
                    cut: true,
                    soft: false,
                    src: None,
                    cut_off: [false; 2],
                });
            }
            // A cap is seen when the eye looks at its face: from the side cut away.
            let facing = if frame.ortho {
                frame.f().dot(s.normal) > 1e-9
            } else {
                (s.origin - frame.e()).dot(s.normal) > 0.0
            };
            if fill && facing {
                for c in &cut.caps {
                    let ring =
                        |r: &Vec<[f64; 2]>| r.iter().map(|p| cut.to_world(*p)).collect::<Vec<_>>();
                    pic.caps.push(
                        std::iter::once(&c.outer)
                            .chain(&c.holes)
                            .map(ring)
                            .collect(),
                    );
                }
            }
        }
    }
    Ok(pic)
}

/// A triangle within this of edge-on (the sine of the angle between it and the view) is
/// seen almost edge-on (#193): see [`Tri2::slack`]. Without the slack lines were lost below
/// about 1e-6, so this leaves room; much wider and ordinary views would change, which the
/// tests pin.
const EDGE_ON: f64 = 1e-4;

/// A triangle in drawing coordinates, counter-clockwise, with its depth plane.
#[derive(Clone, Copy)]
struct Tri2 {
    p: [DVec2; 3],
    /// depth = d0 + dx x + dy y.
    depth: [f64; 3],
    /// Seen almost edge-on (see [`EDGE_ON`]).
    edge_on: bool,
    /// How far off the depth plane can be: in a parallel view in metres (see [`Tri2::of`]), in
    /// perspective as a share of the depth at a point (see [`Frame::depth_plane`]).
    off: f64,
}

impl Tri2 {
    /// The triangle with these corners on the drawing, its depth plane solved from them.
    ///
    /// How far off that plane can be within the triangle (#221): the corners are right to a few
    /// units in the last place of the largest coordinate, and solving for the plane multiplies
    /// that by the triangle's length over its height on the drawing. A face with a corner in
    /// the middle of a side (a section's cut face has one at every joint it crosses) can have a
    /// triangle with three corners in a line: its plane is rounding alone.
    /// The 64 units are margin: worked out exactly for 120,000 random needles, their own corners
    /// were never more than 0.6 of a unit off.
    fn of(q: [DVec3; 3], edge_on: bool) -> Option<Tri2> {
        let mut p = [q[0].truncate(), q[1].truncate(), q[2].truncate()];
        let mut z = [q[0].z, q[1].z, q[2].z];
        let area = (p[1] - p[0]).perp_dot(p[2] - p[0]);
        if !area.is_finite() || area.abs() < 1e-24 {
            return None; // seen edge-on: hides nothing
        }
        if area < 0.0 {
            p.swap(1, 2);
            z.swap(1, 2);
        }
        // Solve the depth plane through the three points.
        let (e1, e2) = (p[1] - p[0], p[2] - p[0]);
        let det = e1.perp_dot(e2);
        let (dz1, dz2) = (z[1] - z[0], z[2] - z[0]);
        let dx = (dz1 * e2.y - dz2 * e1.y) / det;
        let dy = (dz2 * e1.x - dz1 * e2.x) / det;
        let d0 = z[0] - dx * p[0].x - dy * p[0].y;
        let largest = q.iter().fold(0.0, |m: f64, c| m.max(c.abs().max_element()));
        let sides = [q[1] - q[0], q[2] - q[1], q[0] - q[2]];
        let longest = |len: fn(&DVec3) -> f64| sides.iter().map(len).fold(0.0, f64::max);
        let height = det / longest(|s| s.truncate().length());
        Some(Tri2 {
            p,
            depth: [d0, dx, dy],
            edge_on,
            off: 64.0 * f64::EPSILON * largest * longest(|s| s.length()) / height,
        })
    }

    /// How much further behind it an edge must be to be hidden, for a triangle seen almost
    /// edge-on (#193): as far as its depth changes over `tol`. An edge up to `tol` outside
    /// the outline counts as inside, and there the plane is so steep that the depth it gives
    /// can be nearer than the edge by metres; for its own edges, by rounding alone. Zero for
    /// any other triangle.
    fn slack(&self, tol: f64) -> f64 {
        if self.edge_on {
            self.depth[1].hypot(self.depth[2]) * tol
        } else {
            0.0
        }
    }

    fn depth_at(&self, q: DVec2) -> f64 {
        linear(self.depth, q)
    }

    /// The interval of `t` in [0, 1] where `a + t (b - a)` is inside the closed triangle
    /// (within `tol` of its outline counts as inside).
    fn inside(&self, a: DVec2, b: DVec2, tol: f64) -> Option<(f64, f64)> {
        let (mut lo, mut hi) = (0.0f64, 1.0f64);
        for k in 0..3 {
            let (v, w) = (self.p[k], self.p[(k + 1) % 3]);
            let e = w - v;
            let len = e.length();
            // g(t) = e x (P(t) - v) / |e| >= -tol, linear in t.
            let g0 = e.perp_dot(a - v) / len;
            let g1 = e.perp_dot(b - v) / len;
            let (lo2, hi2) = half_interval(g0 + tol, g1 + tol)?;
            lo = lo.max(lo2);
            hi = hi.min(hi2);
            if lo > hi {
                return None;
            }
        }
        Some((lo, hi))
    }

    /// The interval of `t` where `a + t (b - a)` is no more than `past` outside the triangle's
    /// box: the three sides of a needle alone let in what is in line with it far past its tip.
    fn in_box(&self, a: DVec2, b: DVec2, past: f64) -> Option<(f64, f64)> {
        let [p, q, r] = self.p;
        between(p.min(q).min(r) - past, p.max(q).max(r) + past, a, b)
    }
}

/// What a face that passes the eye, or is just before it, hides (#222): all that is behind it
/// in the cone from the eye through it. The part of it nearer than [`NEAR`] is cut away and has no
/// place on the drawing, and it can hide what is metres off: with the eye 0.01 mm from a wall
/// 0.2 m thick, all of the wall's far side within 20 m. So the cone is held as planes through
/// the eye, which the drawing shows as lines, whatever part of the face they come from.
struct Cone {
    /// Inside is where none of these, `c0 + cx x + cy y` on the drawing, is negative.
    sides: [[f64; 3]; 3],
    /// The box round it on the drawing, endless where the face runs past the eye.
    min: DVec2,
    max: DVec2,
    /// The face's depth plane, and how far off it can be (see [`Frame::depth_plane`]).
    depth: [f64; 3],
    off: f64,
}

impl Cone {
    /// The interval of `t` where `a + t (b - a)` (points of the drawing with their depths) is
    /// hidden. Within `tol` of the outline counts as inside, and as for a face seen almost
    /// edge-on (see [`Tri2::slack`]) what is hidden is further behind than the plane's depth
    /// changes over that; `past` as in [`Tri2::in_box`].
    fn hides(&self, a: DVec3, b: DVec3, tol: f64, depth_tol: f64, past: f64) -> Option<(f64, f64)> {
        let (a2, b2) = (a.truncate(), b.truncate());
        let slope = |c: &[f64; 3]| c[1].hypot(c[2]);
        let (mut lo, mut hi) = between(self.min - past, self.max + past, a2, b2)?;
        for c in &self.sides {
            let tol = slope(c) * tol;
            let (lo2, hi2) = half_interval(linear(*c, a2) + tol, linear(*c, b2) + tol)?;
            (lo, hi) = (lo.max(lo2), hi.min(hi2));
        }
        let tol = depth_tol + slope(&self.depth) * tol;
        let behind = |q: DVec3| q.z - linear(self.depth, q.truncate()) - tol + self.off * q.z;
        let (lo2, hi2) = half_interval_strict(behind(a), behind(b))?;
        (lo, hi) = (lo.max(lo2), hi.min(hi2));
        (hi > lo).then_some((lo, hi))
    }
}

/// `c0 + cx x + cy y`.
fn linear(c: [f64; 3], q: DVec2) -> f64 {
    c[0] + c[1] * q.x + c[2] * q.y
}

/// The interval of `t` in [0, 1] where `a + t (b - a)` is in the box from `min` to `max`.
fn between(min: DVec2, max: DVec2, a: DVec2, b: DVec2) -> Option<(f64, f64)> {
    let (mut lo, mut hi) = (0.0f64, 1.0f64);
    for (g0, g1) in [
        (a.x - min.x, b.x - min.x),
        (a.y - min.y, b.y - min.y),
        (max.x - a.x, max.x - b.x),
        (max.y - a.y, max.y - b.y),
    ] {
        let (lo2, hi2) = half_interval(g0, g1)?;
        lo = lo.max(lo2);
        hi = hi.min(hi2);
    }
    Some((lo, hi))
}

/// How far the triangle `t` is from the origin. Measured to points of the triangle, so that for
/// one too thin to have a direction it is not less than it is.
fn from_origin(t: &[DVec3; 3]) -> f64 {
    let n = (t[1] - t[0]).cross(t[2] - t[0]);
    // The shares of the corners in the foot of the perpendicular.
    let w = [0, 1, 2].map(|k: usize| t[(k + 1) % 3].cross(t[(k + 2) % 3]).dot(n));
    let sum = w[0] + w[1] + w[2];
    if sum > 0.0 && w.iter().all(|w| *w >= 0.0) {
        return ((t[0] * w[0] + t[1] * w[1] + t[2] * w[2]) / sum).length();
    }
    let to_side = |k: usize| {
        let (a, d) = (t[k], t[(k + 1) % 3] - t[k]);
        (a + d * (-a.dot(d) / d.length_squared().max(1e-300)).clamp(0.0, 1.0)).length()
    };
    (0..3).map(to_side).fold(f64::INFINITY, f64::min)
}

/// Where the linear function going from `g0` (t = 0) to `g1` (t = 1) is not negative.
fn half_interval(g0: f64, g1: f64) -> Option<(f64, f64)> {
    match (g0 >= 0.0, g1 >= 0.0) {
        (true, true) => Some((0.0, 1.0)),
        (false, false) => None,
        (true, false) => Some((0.0, g0 / (g0 - g1))),
        (false, true) => Some((g0 / (g0 - g1), 1.0)),
    }
}

/// Parameter intervals along an edge.
type Intervals = Vec<(f64, f64)>;

/// The intervals of [0, 1] not covered by `hidden` (visible), and `hidden` merged.
fn complement(mut hidden: Intervals) -> (Intervals, Intervals) {
    hidden.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.total_cmp(&b.1)));
    let mut merged: Intervals = Vec::new();
    for (a, b) in hidden {
        match merged.last_mut() {
            Some(last) if a <= last.1 + 1e-12 => last.1 = last.1.max(b),
            _ => merged.push((a, b)),
        }
    }
    let mut visible = Vec::new();
    let mut at = 0.0;
    for &(a, b) in &merged {
        if a > at {
            visible.push((at, a));
        }
        at = at.max(b);
    }
    if at < 1.0 {
        visible.push((at, 1.0));
    }
    (visible, merged)
}

/// The drawing of `model` seen through `source` (see the module docs).
pub fn draw(
    model: &Model,
    source: &ViewSource,
    opts: &DrawOptions,
) -> Result<Drawing, ExportError> {
    let frame = Frame::of(source)?;
    let mut pic = gather(model, &frame)?;
    let project = |p: DVec3| frame.project(p).expect("in front of the eye");
    let view_dir = |p: DVec3| {
        if frame.ortho {
            frame.f()
        } else {
            (p - frame.e()).normalize_or_zero()
        }
    };
    let on_drawing = |t: [DVec3; 3]| {
        let n = (t[1] - t[0]).cross(t[2] - t[0]).normalize_or_zero();
        let edge_on = n.dot(view_dir(t[0])).abs() < EDGE_ON;
        Tri2::of(t.map(project), edge_on)
    };
    let mut tris: Vec<Tri2> = Vec::new();
    let mut cones: Vec<Cone> = Vec::new();
    let mut past_eye = false;
    if frame.ortho {
        tris.extend(pic.tris.iter().filter_map(|(t, _)| on_drawing(*t)));
    } else {
        // Perspective: what lies behind the eye's near plane is not drawn. What is left of a
        // triangle, here or at a section, has the plane of the whole: a sliver has none to
        // speak of.
        let near: Keep = (frame.e() + frame.f() * NEAR, frame.f());
        let by_eye = |t: &[DVec3; 3]| from_origin(&t.map(|p| p - frame.e())) < BESIDE;
        let beside = pic.tris.iter().any(|(t, _)| by_eye(t));
        for (t, whole) in &pic.tris {
            let Some((depth, off)) = frame.depth_plane(whole) else {
                continue;
            };
            if beside {
                cones.extend(frame.cone(t, whole, (depth, off)));
            }
            let poly = clip_polygon(t, &[near]);
            for k in 1..poly.len().saturating_sub(1) {
                let piece = on_drawing([poly[0], poly[k], poly[k + 1]]);
                tris.extend(piece.map(|p| Tri2 { depth, off, ..p }));
            }
        }
        pic.edges
            .retain_mut(|e| match clip_params(e.a, e.b, &[near]) {
                Some((t0, t1)) => {
                    let (a, b) = (e.a.lerp(e.b, t0), e.a.lerp(e.b, t1));
                    e.a = a;
                    e.b = b;
                    e.cut_off = [t0 > 1e-12, t1 < 1.0 - 1e-12];
                    if let Some((_, s0, s1)) = &mut e.src {
                        let (u0, u1) = (*s0 + (*s1 - *s0) * t0, *s0 + (*s1 - *s0) * t1);
                        (*s0, *s1) = (u0, u1);
                    }
                    true
                }
                None => false,
            });
        // The caps too: a cut that passes the eye was projected from behind it (#214).
        pic.caps = pic
            .caps
            .iter()
            .filter_map(|rings| {
                let kept = clip_cap(rings, near)?;
                past_eye |= kept != *rings;
                Some(kept)
            })
            .collect();
    }
    let boxes: Vec<Aabb> = tris
        .iter()
        .map(|t| Aabb::of(&t.p.map(|q| q.extend(0.0))))
        .collect();
    let bvh = Bvh::build(&boxes);
    // Tolerances from the drawing's size: its faces', or its edges' when no face shows (a
    // sketch on its own, an open mesh seen edge-on; #207). Never both: a line reaching far
    // past the faces would loosen the tolerances they are drawn with.
    let of_edges: Vec<Aabb> = if boxes.is_empty() {
        let flat = |p: DVec3| project(p).truncate().extend(0.0);
        let ends = pic.edges.iter().map(|e| [e.a, e.b].map(flat));
        ends.map(|e| Aabb::of(&e)).collect()
    } else {
        Vec::new()
    };
    let size = boxes
        .iter()
        .chain(&of_edges)
        .fold(Aabb::EMPTY, |a, b| a.union(*b))
        .corners()
        .iter()
        .fold(1e-3f64, |m, p| m.max(p.abs().max_element()));
    let size = if frame.ortho {
        size
    } else {
        size.min((frame.scale * WIDE).max(1e-3))
    };
    let tol2 = size * 1e-9;
    // Pieces shorter than this are left out: no scale shows them, and where a hidden edge
    // meets the outline at a shared corner the depth tolerance leaves a sliver this short.
    let min_len = size * 1e-7;
    let depth_tol = if frame.ortho {
        size * 1e-9 + 1e-12
    } else {
        // depth = -1/z: a relative tolerance of the inverse distance.
        1e-9
    };
    let mut lines = Vec::new();
    for e in &pic.edges {
        if e.soft && !crate::soft_outline(e.normals, -view_dir(e.a.lerp(e.b, 0.5))) {
            continue;
        }
        let (qa, qb) = (project(e.a), project(e.b));
        let (a2, b2) = (qa.truncate(), qb.truncate());
        if a2.distance(b2) <= tol2 {
            continue; // seen end-on
        }
        let lo = a2.min(b2) - DVec2::splat(tol2);
        let hi = a2.max(b2) + DVec2::splat(tol2);
        let mut hidden: Vec<(f64, f64)> = Vec::new();
        let by_cone = |c: &Cone| c.hides(qa, qb, tol2, depth_tol, min_len);
        hidden.extend(cones.iter().filter_map(by_cone));
        bvh.query(
            |bb| bb.min.x <= hi.x && bb.max.x >= lo.x && bb.min.y <= hi.y && bb.max.y >= lo.y,
            |i| {
                let t = &tris[i];
                let Some((t0, t1)) = t.inside(a2, b2, tol2) else {
                    return;
                };
                // Behind the triangle's plane by more than the tolerance and what the plane can
                // be off (a depth is negative): h(t) > 0, linear in t like the depth.
                let tol = depth_tol + t.slack(tol2);
                // A needle in a parallel view: its plane can be off by more than that (#221).
                let needle = frame.ortho && t.off > tol;
                let tol = if needle { t.off } else { tol };
                let off = if frame.ortho { 0.0 } else { t.off };
                let h0 = qa.z - t.depth_at(a2) - tol + off * qa.z;
                let h1 = qb.z - t.depth_at(b2) - tol + off * qb.z;
                if let Some((s0, s1)) = half_interval_strict(h0, h1) {
                    let (u0, u1) = (t0.max(s0), t1.min(s1));
                    if u1 <= u0 {
                        return;
                    }
                    // How far past its tip a needle may hide: no more than is left out anyway.
                    // Other triangles in a parallel view are left as they are.
                    let past = if needle || !frame.ortho {
                        min_len
                    } else {
                        f64::INFINITY
                    };
                    if let Some((v0, v1)) = t.in_box(a2, b2, past) {
                        let (u0, u1) = (u0.max(v0), u1.min(v1));
                        if u1 > u0 {
                            hidden.push((u0, u1));
                        }
                    }
                }
            },
        );
        let kind = if e.cut {
            LineKind::Cut
        } else {
            let (n0, n1) = (e.normals[0], e.normals[1]);
            let v = view_dir(e.a.lerp(e.b, 0.5));
            let (h0, h1) = (n0 != DVec3::ZERO, n1 != DVec3::ZERO);
            let profile = if e.soft || h0 != h1 {
                true
            } else if h0 {
                let (d0, d1) = (n0.dot(v), n1.dot(v));
                (d0 < -1e-9 && d1 > 1e-9) || (d0 > 1e-9 && d1 < -1e-9)
            } else {
                false
            };
            if profile {
                LineKind::Profile
            } else {
                LineKind::Edge
            }
        };
        let (visible, hid) = complement(hidden);
        let mut piece = |(s, t): (f64, f64), kind: LineKind| -> Option<Line> {
            let (p, q) = (qa.lerp(qb, s), qa.lerp(qb, t));
            if p.truncate().distance(q.truncate()) <= min_len {
                return None;
            }
            past_eye |= (e.cut_off[0] && s == 0.0) || (e.cut_off[1] && t == 1.0);
            let (a3, b3) = (frame.unproject(p), frame.unproject(q));
            // Where the ends are along the edge, in the model (a perspective view's drawing
            // is not linear in the model, so not from `s` and `t`).
            let along = |x: DVec3| {
                let d = e.b - e.a;
                ((x - e.a).dot(d) / d.length_squared().max(1e-300)).clamp(0.0, 1.0)
            };
            Some(Line {
                a: p.truncate().to_array(),
                b: q.truncate().to_array(),
                a3: a3.to_array(),
                b3: b3.to_array(),
                kind,
                src: e.src.map(|(edge, t0, t1)| LineSrc {
                    edge,
                    ta: t0 + (t1 - t0) * along(a3),
                    tb: t0 + (t1 - t0) * along(b3),
                }),
            })
        };
        lines.extend(visible.into_iter().filter_map(|iv| piece(iv, kind)));
        if opts.hidden && !e.cut {
            lines.extend(hid.into_iter().filter_map(|iv| piece(iv, LineKind::Hidden)));
        }
    }
    let fills: Vec<Fill> = pic
        .caps
        .iter()
        .map(|rings| Fill {
            rings: rings
                .iter()
                .map(|r| {
                    r.iter()
                        .map(|p| project(*p).truncate().to_array())
                        .collect()
                })
                .collect(),
        })
        .collect();
    let mut bounds: Option<[f64; 4]> = None;
    let mut grow = |p: [f64; 2]| {
        let b = bounds.get_or_insert([p[0], p[1], p[0], p[1]]);
        b[0] = b[0].min(p[0]);
        b[1] = b[1].min(p[1]);
        b[2] = b[2].max(p[0]);
        b[3] = b[3].max(p[1]);
    };
    for l in &lines {
        grow(l.a);
        grow(l.b);
    }
    for f in &fills {
        f.rings.iter().flatten().for_each(|p| grow(*p));
    }
    let mut h = StableHasher::default();
    h.tag("drawing");
    for v in [frame.right, frame.up, frame.forward, frame.eye] {
        v.iter().for_each(|x| h.len(*x));
    }
    h.u64(u64::from(frame.ortho));
    h.usize(lines.len());
    for l in &lines {
        l.a.iter().chain(&l.b).for_each(|x| h.len(*x));
        h.u64(l.kind as u64);
    }
    h.usize(fills.len());
    for f in &fills {
        for r in &f.rings {
            h.usize(r.len());
            r.iter().flatten().for_each(|x| h.len(*x));
        }
    }
    Ok(Drawing {
        frame,
        lines,
        fills,
        bounds,
        hash: format!("{:016x}", h.finish()),
        edges: pic.refs,
        past_eye,
    })
}

/// Where the linear function from `h0` to `h1` is strictly positive.
fn half_interval_strict(h0: f64, h1: f64) -> Option<(f64, f64)> {
    match (h0 > 0.0, h1 > 0.0) {
        (true, true) => Some((0.0, 1.0)),
        (false, false) => None,
        (true, false) => Some((0.0, h0 / (h0 - h1))),
        (false, true) => Some((h0 / (h0 - h1), 1.0)),
    }
}

/// The drawing of scene `scene` (its tags, style and sections) or of the model as it is.
pub fn draw_scene(
    model: &Model,
    scene: Option<&str>,
    source: &ViewSource,
    opts: &DrawOptions,
) -> Result<Drawing, ExportError> {
    match scene {
        Some(name) => {
            let m = model
                .as_scene(name)
                .map_err(|e| ExportError::BadView(e.to_string()))?;
            draw(&m, source, opts)
        }
        None => draw(model, source, opts),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use sawhorse_kernel::model::{Model, Op};

    fn cube() -> Model {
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
        m
    }

    fn std(view: StdView) -> ViewSource {
        ViewSource::Standard { view }
    }

    fn visible(d: &Drawing) -> usize {
        d.lines
            .iter()
            .filter(|l| l.kind != LineKind::Hidden)
            .count()
    }

    /// A 24-segment circle of radius 0.3 m at the origin pulled 0.4 m up: as a curve (its
    /// walls soft and smooth, lane 23) or as plain edges (hard seams).
    fn cylinder(curve: bool) -> Model {
        use sawhorse_kernel::curve::{CurveKind, CurveSpec};
        let mut m = Model::with_ground_sketch();
        let points: Vec<[f64; 3]> = (0..24)
            .map(|k| {
                let a = std::f64::consts::TAU * k as f64 / 24.0;
                [0.3 * a.cos(), 0.3 * a.sin(), 0.0]
            })
            .collect();
        m.apply(&Op::Draw {
            target: sawhorse_kernel::model::DrawTarget::Sketch { sketch: 1 },
            points,
            closed: true,
            curve: curve.then_some(CurveSpec {
                kind: CurveKind::Circle,
                centre: Some([0.0; 3]),
            }),
        })
        .unwrap();
        m.apply(&Op::Extrude {
            sketch: 1,
            region: 1,
            distance: 0.4,
        })
        .unwrap();
        m
    }

    /// The visible lines that run straight up the drawing.
    fn uprights(d: &Drawing) -> Vec<&Line> {
        d.lines
            .iter()
            .filter(|l| l.kind != LineKind::Hidden)
            .filter(|l| (l.a[0] - l.b[0]).abs() < 1e-9 && (l.a[1] - l.b[1]).abs() > 1e-6)
            .collect()
    }

    #[test]
    fn a_pulled_circle_seen_from_the_front_is_its_outline_not_its_seams() {
        // Lane 23b (verifier R5): the walls of a pulled circle are soft, and a sheet's
        // viewport drew all their seams (13 upright lines in front). Now a soft edge is drawn
        // only where the surface turns away: the two sides of the outline, as SketchUp's
        // elevations and the SVG export draw it.
        for view in [StdView::Front, StdView::Back, StdView::Left, StdView::Right] {
            let d = draw(&cylinder(true), &std(view), &DrawOptions::default()).unwrap();
            let up = uprights(&d);
            assert_eq!(up.len(), 2, "{view:?}: {up:?}");
            assert!(up.iter().all(|l| l.kind == LineKind::Profile), "{up:?}");
            // At the cylinder's sides, 0.6 m apart.
            let xs: Vec<f64> = up.iter().map(|l| l.a[0]).collect();
            assert!(((xs[0] - xs[1]).abs() - 0.6).abs() < 1e-9, "{xs:?}");
        }
        // Hard seams (the same circle drawn as plain edges) are all drawn, as before.
        let d = draw(
            &cylinder(false),
            &std(StdView::Front),
            &DrawOptions::default(),
        )
        .unwrap();
        assert_eq!(uprights(&d).len(), 13);
        // From the top the soft cylinder is its rim; turned a little, still two outlines.
        let d = draw(&cylinder(true), &std(StdView::Top), &DrawOptions::default()).unwrap();
        assert_eq!(visible(&d), 24);
        let iso = draw(&cylinder(true), &std(StdView::Iso), &DrawOptions::default()).unwrap();
        let seams = iso
            .lines
            .iter()
            .filter(|l| l.kind != LineKind::Hidden)
            .filter(|l| (l.a3[2] - l.b3[2]).abs() > 0.39)
            .count();
        assert_eq!(seams, 2, "{:?}", iso.lines);
    }

    #[test]
    fn a_cube_face_on_is_its_four_front_edges() {
        let m = cube();
        for v in [
            StdView::Front,
            StdView::Top,
            StdView::Left,
            StdView::Right,
            StdView::Back,
            StdView::Bottom,
        ] {
            let d = draw(&m, &std(v), &DrawOptions::default()).unwrap();
            assert_eq!(visible(&d), 4, "{v:?}: {:?}", d.lines);
            // Each is a silhouette (its other face is seen edge-on, turned away).
            let b = d.bounds.unwrap();
            assert!((b[2] - b[0] - 1.0).abs() < 1e-12 && (b[3] - b[1] - 1.0).abs() < 1e-12);
        }
    }

    #[test]
    fn a_cube_in_a_three_quarter_view_shows_nine_edges_and_hides_three() {
        let m = cube();
        // A generic parallel view from the -X, -Y, +Z side, not along a diagonal.
        let cam = ViewSource::Camera {
            camera: CameraSpec {
                eye: [-3.0, -4.0, 5.0],
                target: [0.5, 0.5, 0.5],
                up: [0.0, 0.0, 1.0],
                parallel: true,
                fov: 35.0,
            },
        };
        let d = draw(&m, &cam, &DrawOptions { hidden: true }).unwrap();
        assert_eq!(visible(&d), 9, "{:?}", d.lines);
        assert_eq!(
            d.lines
                .iter()
                .filter(|l| l.kind == LineKind::Hidden)
                .count(),
            3
        );
        // The six silhouette edges are profiles.
        assert_eq!(
            d.lines
                .iter()
                .filter(|l| l.kind == LineKind::Profile)
                .count(),
            6
        );
        // The same in perspective: the projective map keeps it exact.
        let persp = ViewSource::Camera {
            camera: CameraSpec {
                parallel: false,
                ..match cam {
                    ViewSource::Camera { camera } => camera,
                    _ => unreachable!(),
                }
            },
        };
        let p = draw(&m, &persp, &DrawOptions::default()).unwrap();
        assert_eq!(visible(&p), 9);
        // Every visible line knows its model points: the anchors project back onto it.
        for l in &d.lines {
            let q = d.frame.project(DVec3::from_array(l.a3)).unwrap();
            assert!((q.truncate() - DVec2::from_array(l.a)).length() < 1e-9);
        }
        // Deterministic.
        assert_eq!(draw(&m, &cam, &DrawOptions { hidden: true }).unwrap(), d);
    }

    #[test]
    fn an_edge_partly_behind_another_solid_is_split() {
        let mut m = cube();
        // A second, taller box in front of the cube's right half (seen from the front).
        let sawhorse_kernel::model::OpOutcome::SketchEdited { regions } = m
            .apply(&Op::AddRectangle {
                sketch: 1,
                x: 0.5,
                y: -2.0,
                w: 1.0,
                h: 0.5,
            })
            .unwrap()
        else {
            panic!()
        };
        let region = regions[0];
        m.apply(&Op::Extrude {
            sketch: 1,
            region,
            distance: 2.0,
        })
        .unwrap();
        let d = draw(&m, &std(StdView::Front), &DrawOptions::default()).unwrap();
        // The cube's top front edge (z = 1, x 0..1) shows only from x = 0 to 0.5.
        let top: Vec<&Line> = d
            .lines
            .iter()
            .filter(|l| (l.a[1] - 1.0).abs() < 1e-12 && (l.b[1] - 1.0).abs() < 1e-12)
            .collect();
        assert_eq!(top.len(), 1, "{top:?}");
        let (x0, x1) = (top[0].a[0].min(top[0].b[0]), top[0].a[0].max(top[0].b[0]));
        // (The closed inside test hides a few nanometres early.)
        assert!(x0.abs() < 1e-12 && (x1 - 0.5).abs() < 1e-8, "{x0} {x1}");
    }

    #[test]
    fn a_section_cut_draws_its_outline_and_fill_and_hides_what_is_behind() {
        let mut m = cube();
        m.apply(&Op::AddSection {
            origin: [0.0, 0.5, 0.0],
            normal: [0.0, 1.0, 0.0],
            name: None,
            active: true,
            hidden: false,
        })
        .unwrap();
        // From the front (looking +Y at the cut face): the cut's four lines, filled.
        let d = draw(&m, &std(StdView::Front), &DrawOptions::default()).unwrap();
        assert_eq!(
            d.lines.iter().filter(|l| l.kind == LineKind::Cut).count(),
            4
        );
        assert_eq!(d.fills.len(), 1);
        // The cube's front edges at y = 0 are cut away, and its back edges hide behind the cap.
        assert_eq!(visible(&d), 4, "{:?}", d.lines);
        // From the back: the uncut back face; the cap faces away, so no fill.
        let b = draw(&m, &std(StdView::Back), &DrawOptions::default()).unwrap();
        assert!(b.fills.is_empty());
        assert_eq!(visible(&b), 4);
    }

    #[test]
    fn a_cap_is_clipped_with_its_holes() {
        let ring = |ps: &[[f64; 2]]| -> Vec<DVec3> {
            ps.iter().map(|p| DVec3::new(p[0], p[1], 0.0)).collect()
        };
        // What is kept: y from 0 up.
        let keep: Keep = (DVec3::ZERO, DVec3::Y);
        let outer = ring(&[[0.0, -1.0], [4.0, -1.0], [4.0, 2.0], [0.0, 2.0]]);
        let hole = |y0: f64, y1: f64| ring(&[[1.0, y0], [1.0, y1], [3.0, y1], [3.0, y0]]);
        // A hole cut through is cut, one in front stays point for point; one behind and one
        // that only touches the plane go.
        let ahead = hole(0.5, 1.0);
        let cap = [
            outer.clone(),
            hole(-0.5, 1.0),
            ahead.clone(),
            hole(-0.5, -0.2),
            hole(-0.5, 0.0),
        ];
        let got = clip_cap(&cap, keep).unwrap();
        let cut = ring(&[[4.0, 0.0], [4.0, 2.0], [0.0, 2.0], [0.0, 0.0]]);
        let through = ring(&[[1.0, 0.0], [1.0, 1.0], [3.0, 1.0], [3.0, 0.0]]);
        assert_eq!(got, [cut, through, ahead.clone()]);
        // In front, even on the plane: point for point.
        let on = ring(&[[0.0, 0.0], [4.0, 0.0], [4.0, 2.0], [0.0, 2.0]]);
        let whole = vec![on, ahead];
        assert_eq!(clip_cap(&whole, keep), Some(whole));
        // Touching the plane from behind, by an edge or by a corner: nothing. The hole of an
        // outer ring that goes goes with it.
        let below = ring(&[[0.0, -2.0], [4.0, -2.0], [4.0, 0.0], [0.0, 0.0]]);
        let tip = ring(&[[0.0, -2.0], [4.0, -2.0], [2.0, 0.0]]);
        assert_eq!(clip_cap(&[below], keep), None);
        assert_eq!(clip_cap(&[tip, hole(0.5, 1.0)], keep), None);
    }

    #[test]
    fn frames_project_and_unproject() {
        let f = Frame::of(&std(StdView::Front)).unwrap();
        let p = DVec3::new(1.0, 2.0, 3.0);
        let q = f.project(p).unwrap();
        assert_eq!(q.truncate(), DVec2::new(1.0, 3.0));
        assert!(f.unproject(q).distance(p) < 1e-12);
        let c = Frame::of(&ViewSource::Camera {
            camera: CameraSpec {
                eye: [0.0, -10.0, 1.0],
                target: [0.0, 0.0, 1.0],
                up: [0.0, 0.0, 1.0],
                parallel: false,
                fov: 35.0,
            },
        })
        .unwrap();
        let q = c.project(p).unwrap();
        assert!(c.unproject(q).distance(p) < 1e-9);
        assert!(
            c.project(DVec3::new(0.0, -20.0, 0.0)).is_none(),
            "behind the eye"
        );
    }
}
