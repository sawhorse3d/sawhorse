//! A drawing sheet laid out on paper (lane 12, ADR-0010): every item of a sheet turned into
//! simple primitives in paper metres (lines, filled rings, rectangles, text, images), the
//! one picture the sheet canvas, the PDF, the SVG, the DXF and the PNG all draw, so what
//! you see is what prints.
//!
//! - **Viewports** draw the hidden-line [`crate::drawing`] of their scene or view at their
//!   scale (a model length times the scale's factor is its length on paper), centred on the
//!   drawing or on the point the viewport keeps, clipped to their rectangle. Not-to-scale
//!   views (isometric, perspective) fit their rectangle; a perspective view with lines that
//!   run past its eye fits what its camera sees (#216). Pens: profiles 0.5 mm, edges
//!   0.25 mm, cut lines 0.7 mm, hidden lines 0.18 mm dashed; section caps filled.
//! - **Dimensions** are computed from their model points every time (never stored as
//!   paper): their value is what [`measure`] reads in the viewport's view, written in the
//!   sheet's length format; their lines follow the points wherever the viewport puts them.
//!   A point anchored on a solid (`ModelAnchor`) is found again on the solid as it is now,
//!   so a dimension follows push/pull, Move, Rotate and Scale; a point that is not (or
//!   whose corner is gone) stays where it was placed. Arrows or a number that do not fit
//!   between a straight one's extension lines go outside, the number past an end with no other
//!   dimension's number where there is one; nothing stores that.
//! - **Labels** (with leaders to the paper or to model points), **cut-list tables** (the
//!   kernel's cut list in the item's columns), **images**, **lines**, **rectangles**, each
//!   viewport's **caption**, the **margin frame** and the **title block**.
//!
//! Deterministic and hashed (the hash covers every primitive at 1 nm).

use glam::{DVec2, DVec3};
use sawhorse_kernel::Model;
use sawhorse_kernel::cutlist::{CutOptions, Rounding};
use sawhorse_kernel::hash::StableHasher;
use sawhorse_kernel::paper::{
    DimKind, LengthFormat, Scale, circumcentre, format_angle, format_length, measure, measure_true,
};
use sawhorse_kernel::sheets::{DimStyle, ItemKind, LeaderEnd, PaperUnits, Sheet, ViewportSource};
use sawhorse_kernel::tolerance::LENGTH_EPS;

use crate::drawing::{CameraSpec, DrawOptions, Drawing, Frame, LineKind, ViewSource, draw_scene};

const MM: f64 = 0.001;
const IN: f64 = 0.0254;

/// Pens (paper metres).
pub const PEN_PROFILE: f64 = 0.5 * MM;
pub const PEN_EDGE: f64 = 0.25 * MM;
pub const PEN_CUT: f64 = 0.7 * MM;
pub const PEN_HIDDEN: f64 = 0.18 * MM;
pub const PEN_THIN: f64 = 0.18 * MM;
/// Dimension text height.
pub const DIM_TEXT: f64 = 2.4 * MM;
/// Length of an arrowhead.
const ARROW: f64 = 2.4 * MM;

const INK: [u8; 3] = [24, 26, 25];
const GREY: [u8; 3] = [110, 116, 112];
const LIGHT: [u8; 3] = [170, 174, 170];

/// How text sits on its point.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Anchor {
    Start,
    Middle,
    End,
}

/// A primitive of a sheet, paper metres from the top-left corner, y down.
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
#[serde(tag = "p", rename_all = "snake_case")]
pub enum Prim {
    Line {
        a: [f64; 2],
        b: [f64; 2],
        width: f64,
        #[serde(skip_serializing_if = "Option::is_none")]
        dash: Option<[f64; 2]>,
        color: [u8; 3],
    },
    /// Filled rings (even-odd).
    Fill {
        rings: Vec<Vec<[f64; 2]>>,
        color: [u8; 3],
    },
    Rect {
        rect: [f64; 4],
        width: f64,
        #[serde(skip_serializing_if = "Option::is_none")]
        stroke: Option<[u8; 3]>,
        #[serde(skip_serializing_if = "Option::is_none")]
        fill: Option<[u8; 3]>,
    },
    /// One line of text: `at` is on its baseline; `angle` in degrees, counter-clockwise on
    /// the page; `max` the width it must fit (shortened with "..." when longer).
    Text {
        at: [f64; 2],
        text: String,
        size: f64,
        anchor: Anchor,
        #[serde(skip_serializing_if = "is_zero")]
        angle: f64,
        #[serde(skip_serializing_if = "std::ops::Not::not")]
        bold: bool,
        #[serde(skip_serializing_if = "Option::is_none")]
        max: Option<f64>,
        color: [u8; 3],
    },
    /// An image the model holds, drawn into `rect`.
    Image { rect: [f64; 4], path: String },
}

fn is_zero(x: &f64) -> bool {
    *x == 0.0
}

/// Where a viewport puts the model: drawing point `centre` at its rectangle's centre, at
/// `factor` paper metres per drawing unit.
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct ViewportInfo {
    pub id: u64,
    pub rect: [f64; 4],
    pub frame: Frame,
    pub factor: f64,
    pub centre: [f64; 2],
    /// To scale (the scale's factor) or fitted (NTS).
    pub to_scale: bool,
    /// Why it could not be drawn, if it could not.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub problem: Option<String>,
}

impl ViewportInfo {
    /// Paper point of a drawing point.
    pub fn paper(&self, d: DVec2) -> DVec2 {
        let cx = self.rect[0] + self.rect[2] / 2.0;
        let cy = self.rect[1] + self.rect[3] / 2.0;
        DVec2::new(
            cx + (d.x - self.centre[0]) * self.factor,
            cy - (d.y - self.centre[1]) * self.factor,
        )
    }

    /// Paper point of a model point (`None`: behind a perspective eye).
    pub fn model_to_paper(&self, p: DVec3) -> Option<DVec2> {
        self.frame.project(p).map(|q| self.paper(q.truncate()))
    }

    /// Drawing point of a paper point.
    pub fn drawing(&self, q: DVec2) -> DVec2 {
        let cx = self.rect[0] + self.rect[2] / 2.0;
        let cy = self.rect[1] + self.rect[3] / 2.0;
        DVec2::new(
            self.centre[0] + (q.x - cx) / self.factor,
            self.centre[1] - (q.y - cy) / self.factor,
        )
    }
}

/// What the canvas needs to pick and edit an item.
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct ItemInfo {
    pub id: u64,
    pub kind: &'static str,
    /// `[x, y, w, h]` around everything it draws.
    pub bounds: [f64; 4],
    /// A dimension's text, as drawn.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    /// A dimension's model points as drawn: its anchors found on the model as it is now.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub points: Option<Vec<[f64; 3]>>,
    /// A dimension with a point whose anchor is no longer on the model (the solid or the
    /// corner is gone): that point stays where it was placed.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub detached: bool,
    /// The range of `prims` it drew (`start..end`): the canvas moves them while dragging.
    pub prims: [usize; 2],
}

/// A sheet laid out (see the module docs).
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct SheetRender {
    pub id: u64,
    pub name: String,
    /// Width and height, metres.
    pub size: [f64; 2],
    pub prims: Vec<Prim>,
    pub items: Vec<ItemInfo>,
    pub viewports: Vec<ViewportInfo>,
    /// Every viewport's drawing hash (what goldens compare).
    pub drawings: Vec<String>,
    pub hash: String,
}

// ---- text metrics -------------------------------------------------------------------

/// Helvetica advance widths (1/1000 em) for ASCII 32..126 (the font's public metrics, the
/// same table the PDF writer uses).
const HELVETICA: [u16; 95] = [
    278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556,
    556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667,
    611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667,
    667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500,
    222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];

/// Width of `s` at text height `size` (Helvetica; bold about 5% wider).
pub fn text_width(s: &str, size: f64, bold: bool) -> f64 {
    let w: u32 = s
        .chars()
        .map(|c| {
            let k = c as u32;
            if (32..=126).contains(&k) {
                return u32::from(HELVETICA[(k - 32) as usize]);
            }
            // The few others the PDF writer encodes (src/cutlist/pdf.ts, WIDE); anything
            // else is drawn as "?" there, 556 wide.
            match c {
                '×' => 584,
                '·' => 278,
                '—' => 1000,
                '²' => 333,
                '½' | '¼' | '¾' => 834,
                '°' => 400,
                '’' => 222,
                '“' | '”' => 333,
                'Ø' => 778,
                _ => 556,
            }
        })
        .sum();
    f64::from(w) * size * if bold { 1.05 } else { 1.0 } / 1000.0
}

/// `s` shortened with "..." to fit `width` (as the PDF writer's `fit` does).
pub fn fit_text(s: &str, size: f64, width: f64, bold: bool) -> String {
    if text_width(s, size, bold) <= width {
        return s.to_string();
    }
    let mut t: Vec<char> = s.chars().collect();
    while t.len() > 1
        && text_width(&format!("{}...", t.iter().collect::<String>()), size, bold) > width
    {
        t.pop();
    }
    format!("{}...", t.iter().collect::<String>().trim_end())
}

// ---- geometry helpers -------------------------------------------------------------------

/// Liang-Barsky: the part of segment a-b inside `rect`.
fn clip_line(a: DVec2, b: DVec2, r: [f64; 4]) -> Option<(DVec2, DVec2)> {
    let (x0, y0, x1, y1) = (r[0], r[1], r[0] + r[2], r[1] + r[3]);
    let d = b - a;
    let (mut t0, mut t1) = (0.0f64, 1.0f64);
    for (p, q) in [
        (-d.x, a.x - x0),
        (d.x, x1 - a.x),
        (-d.y, a.y - y0),
        (d.y, y1 - a.y),
    ] {
        if p == 0.0 {
            if q < 0.0 {
                return None;
            }
        } else {
            let t = q / p;
            if p < 0.0 {
                t0 = t0.max(t);
            } else {
                t1 = t1.min(t);
            }
        }
    }
    (t0 < t1).then(|| (a + d * t0, a + d * t1))
}

/// Sutherland-Hodgman: a ring clipped to `rect`.
fn clip_ring(ring: &[DVec2], r: [f64; 4]) -> Vec<DVec2> {
    let edges: [(DVec2, f64); 4] = [
        (DVec2::X, r[0]),
        (-DVec2::X, -(r[0] + r[2])),
        (DVec2::Y, r[1]),
        (-DVec2::Y, -(r[1] + r[3])),
    ];
    let mut out = ring.to_vec();
    for (n, c) in edges {
        let pts = std::mem::take(&mut out);
        for i in 0..pts.len() {
            let (p, q) = (pts[i], pts[(i + 1) % pts.len()]);
            let (dp, dq) = (p.dot(n) - c, q.dot(n) - c);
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

/// Grows a bounds box.
#[derive(Default)]
struct Bounds(Option<[f64; 4]>);

impl Bounds {
    fn add(&mut self, p: [f64; 2]) {
        let b = self.0.get_or_insert([p[0], p[1], p[0], p[1]]);
        b[0] = b[0].min(p[0]);
        b[1] = b[1].min(p[1]);
        b[2] = b[2].max(p[0]);
        b[3] = b[3].max(p[1]);
    }
    fn rect(&self) -> [f64; 4] {
        self.0
            .map_or([0.0; 4], |b| [b[0], b[1], b[2] - b[0], b[3] - b[1]])
    }
}

fn line(a: DVec2, b: DVec2, width: f64, color: [u8; 3]) -> Prim {
    Prim::Line {
        a: a.to_array(),
        b: b.to_array(),
        width,
        dash: None,
        color,
    }
}

fn text(at: DVec2, s: &str, size: f64, anchor: Anchor, bold: bool) -> Prim {
    Prim::Text {
        at: at.to_array(),
        text: s.to_string(),
        size,
        anchor,
        angle: 0.0,
        bold,
        max: None,
        color: INK,
    }
}

/// An arrowhead at `tip` pointing along `dir` (unit), as a filled triangle.
fn arrow(tip: DVec2, dir: DVec2) -> Prim {
    let (len, half) = (ARROW, 0.75 * MM);
    let back = tip - dir * len;
    let n = dir.perp();
    Prim::Fill {
        rings: vec![vec![
            tip.to_array(),
            (back + n * half).to_array(),
            (back - n * half).to_array(),
        ]],
        color: INK,
    }
}

/// The end of a dimension line at `p` along `dir` (unit, pointing outwards), in `style`.
fn dim_end(out: &mut Vec<Prim>, p: DVec2, dir: DVec2, style: DimStyle) {
    match style {
        DimStyle::Arrows => out.push(arrow(p, dir)),
        DimStyle::Ticks => {
            // A slash at 45 degrees across the line.
            let s = (dir + dir.perp()).normalize() * 1.6 * MM;
            out.push(line(p - s, p + s, 0.35 * MM, INK));
        }
        DimStyle::Dots => {
            let r = 0.6 * MM;
            let ring: Vec<[f64; 2]> = (0..12)
                .map(|k| {
                    let a = std::f64::consts::TAU * f64::from(k) / 12.0;
                    (p + DVec2::new(a.cos(), a.sin()) * r).to_array()
                })
                .collect();
            out.push(Prim::Fill {
                rings: vec![ring],
                color: INK,
            });
        }
    }
}

/// Whether text along `d` reads the way `d` points: to the right, or straight up the page.
fn reads_along(d: DVec2) -> bool {
    !(d.x < -1e-12 || (d.x.abs() <= 1e-12 && d.y > 0.0))
}

/// Text along a line from `a` to `b`, centred, `lift` above it, kept upright.
fn text_along(a: DVec2, b: DVec2, s: &str, lift: f64) -> Prim {
    let mut d = b - a;
    if !reads_along(d) {
        d = -d;
    }
    let d = d.normalize_or(DVec2::X);
    // Paper y runs down: "above" the line is -perp in page terms.
    let up = DVec2::new(d.y, -d.x);
    let mid = (a + b) * 0.5 + up * lift;
    let angle = (-d.y).atan2(d.x).to_degrees();
    Prim::Text {
        at: mid.to_array(),
        text: s.to_string(),
        size: DIM_TEXT,
        anchor: Anchor::Middle,
        angle: if angle.abs() < 1e-9 { 0.0 } else { angle },
        bold: false,
        max: None,
        color: INK,
    }
}

// ---- the sheet ----------------------------------------------------------------------------

/// What the sheet render needs to know beyond the sheet.
#[derive(Debug, Clone, Copy, Default, serde::Deserialize)]
pub struct RenderOptions {
    /// The sheet's number and the document's count of sheets, for "n of N".
    #[serde(default)]
    pub number: usize,
    #[serde(default)]
    pub count: usize,
}

fn source_of(s: &ViewportSource, model: &Model) -> (Option<String>, ViewSource) {
    match s {
        ViewportSource::Standard { view } => (None, ViewSource::Standard { view: *view }),
        ViewportSource::Camera { camera } => (None, ViewSource::Camera { camera: *camera }),
        ViewportSource::Scene { name } => {
            let cam = model
                .scenes()
                .iter()
                .find(|sc| sc.name == *name)
                .map(|sc| sawhorse_kernel::paper::CameraSpec {
                    eye: sc.eye,
                    target: sc.target,
                    up: sc.up,
                    parallel: sc.parallel,
                    fov: sc.fov,
                })
                .unwrap_or(sawhorse_kernel::paper::CameraSpec {
                    eye: [0.0, -1.0, 0.0],
                    target: [0.0; 3],
                    up: [0.0, 0.0, 1.0],
                    parallel: true,
                    fov: 35.0,
                });
            (Some(name.clone()), ViewSource::Camera { camera: cam })
        }
    }
}

/// What a perspective view that runs past its eye is fitted to (#216), as
/// `[x0, y0, x1, y1]` on the drawing: the camera's picture, its field of view high and as wide
/// as `rect` is for its height, and of that the part the drawing covers. `None`: nothing of the
/// drawing is in the picture, or the camera's field of view is none.
fn seen_by_camera(d: &Drawing, camera: &CameraSpec, rect: [f64; 4]) -> Option<[f64; 4]> {
    if !(camera.fov > 0.0 && camera.fov < 180.0) {
        return None;
    }
    let high = d.frame.scale * (camera.fov / 2.0).to_radians().tan();
    let wide = high * rect[2] / rect[3];
    let picture = [-wide, -high, 2.0 * wide, 2.0 * high];
    let mut b = Bounds::default();
    for l in &d.lines {
        if let Some((p, q)) = clip_line(l.a.into(), l.b.into(), picture) {
            b.add(p.to_array());
            b.add(q.to_array());
        }
    }
    for f in &d.fills {
        let rings: Vec<Vec<DVec2>> = f
            .rings
            .iter()
            .map(|r| {
                clip_ring(
                    &r.iter().map(|p| DVec2::from(*p)).collect::<Vec<_>>(),
                    picture,
                )
            })
            .collect();
        // A hole as large as the picture leaves nothing of the fill in it. Holes run the other
        // way round, so that the areas add up to what is filled.
        let area: f64 = rings
            .iter()
            .flat_map(|r| (0..r.len()).map(|k| r[k].perp_dot(r[(k + 1) % r.len()])))
            .sum();
        if area.abs() > 1e-9 * wide * high {
            rings.iter().flatten().for_each(|p| b.add(p.to_array()));
        }
    }
    b.0
}

/// The drawing of one viewport item and where it puts the model.
pub fn viewport_drawing(
    model: &Model,
    item: &ItemKind,
    id: u64,
) -> Option<(Drawing, ViewportInfo)> {
    let ItemKind::Viewport {
        rect,
        source,
        scale,
        centre,
        hidden_lines,
        ..
    } = item
    else {
        return None;
    };
    let (scene, view) = source_of(source, model);
    let drawn = draw_scene(
        model,
        scene.as_deref(),
        &view,
        &DrawOptions {
            hidden: *hidden_lines,
        },
    );
    let (drawing, problem) = match drawn {
        Ok(d) => (d, None),
        Err(e) => (
            Drawing {
                frame: Frame::of(&ViewSource::Standard {
                    view: sawhorse_kernel::paper::StdView::Front,
                })
                .ok()?,
                lines: Vec::new(),
                fills: Vec::new(),
                bounds: None,
                hash: String::new(),
                edges: Vec::new(),
                past_eye: false,
            },
            Some(e.to_string()),
        ),
    };
    let seen = match &view {
        ViewSource::Camera { camera } if drawing.past_eye && scale.factor().is_none() => {
            seen_by_camera(&drawing, camera, *rect)
        }
        _ => None,
    };
    let b = seen
        .or(drawing.bounds)
        .unwrap_or([-0.05, -0.05, 0.05, 0.05]);
    let (dw, dh) = ((b[2] - b[0]).max(1e-6), (b[3] - b[1]).max(1e-6));
    let (factor, to_scale) = match scale.factor() {
        Some(f) => (f, true),
        None => (0.92 * (rect[2] / dw).min(rect[3] / dh), false),
    };
    let c = centre.unwrap_or([(b[0] + b[2]) / 2.0, (b[1] + b[3]) / 2.0]);
    let info = ViewportInfo {
        id,
        rect: *rect,
        frame: drawing.frame,
        factor,
        centre: c,
        to_scale,
        problem,
    };
    Some((drawing, info))
}

/// The scale label a title block shows when its field is empty.
fn scale_note(sheet: &Sheet) -> String {
    let mut labels: Vec<String> = Vec::new();
    for it in &sheet.items {
        if let ItemKind::Viewport { scale, .. } = &it.kind
            && *scale != Scale::Nts
            && !labels.contains(&scale.label())
        {
            labels.push(scale.label());
        }
    }
    match labels.len() {
        0 => String::new(),
        1 => labels.remove(0),
        _ => "As noted".into(),
    }
}

/// What a dimension measures and says, before it is drawn.
struct Reading {
    /// Its points in the model, found again on their solids.
    model: Vec<DVec3>,
    /// A point's solid or corner is gone.
    detached: bool,
    words: String,
    /// The points on the paper, when the view can put every one of them there.
    paper: Option<Vec<DVec2>>,
}

/// The reading of a dimension whose viewport is on the sheet.
fn read_dimension(
    model: &Model,
    sheet: &Sheet,
    viewports: &[ViewportInfo],
    kind: &ItemKind,
) -> Option<Reading> {
    let ItemKind::Dimension {
        viewport,
        dim,
        points,
        anchors,
        text: own,
        ..
    } = kind
    else {
        return None;
    };
    let info = viewports.iter().find(|v| v.id == *viewport)?;
    let mut detached = false;
    let model_pts: Vec<DVec3> = points
        .iter()
        .enumerate()
        .map(|(i, p)| {
            let Some(Some(a)) = anchors.get(i) else {
                return DVec3::from_array(*p);
            };
            match model.anchor_point(a, *p) {
                Some(q) => DVec3::from_array(q),
                None => {
                    detached = true;
                    DVec3::from_array(*p)
                }
            }
        })
        .collect();
    let r = DVec3::from_array(info.frame.right);
    let u = DVec3::from_array(info.frame.up);
    // To scale: what the view shows, measured in its plane. Not to scale (isometric,
    // perspective): the model's own length, or "NTS" for a horizontal or vertical one, never a
    // foreshortened length (lane 12c).
    let square = sheet.items.iter().any(|i| {
        i.id == *viewport
            && matches!(&i.kind, ItemKind::Viewport { source, .. }
                if model.viewport_can_be_to_scale(source))
    });
    let value = if square {
        measure(r, u, *dim, &model_pts)
    } else {
        measure_true(*dim, &model_pts)
    };
    let nts = !square
        && matches!(dim, DimKind::Horizontal | DimKind::Vertical)
        && model_pts.iter().all(|p| p.is_finite());
    let fmt = sheet.setup.format;
    let words = match (own, value) {
        (Some(t), _) => t.clone(),
        (None, Some(v)) => match dim {
            DimKind::Angular => format_angle(v),
            DimKind::Radius => format!("R {}", format_length(v, fmt)),
            DimKind::Diameter => format!("Ø {}", format_length(v, fmt)),
            _ => format_length(v, fmt),
        },
        (None, None) if nts => "NTS".into(),
        (None, None) => "?".into(),
    };
    let paper = model_pts.iter().map(|p| info.model_to_paper(*p)).collect();
    Some(Reading {
        model: model_pts,
        detached,
        words,
        paper,
    })
}

/// Lay out sheet `id` of `model` (see the module docs).
pub fn render(model: &Model, id: u64, opts: &RenderOptions) -> Option<SheetRender> {
    let sheet = model.sheet(id)?;
    let (w, h) = sheet.setup.size();
    let mut prims: Vec<Prim> = Vec::new();
    let mut items = Vec::new();
    let mut viewports: Vec<ViewportInfo> = Vec::new();
    let mut drawings = Vec::new();
    let fmt = sheet.setup.format;
    // The margin frame.
    let [mt, mr, mb, ml] = sheet.setup.margins;
    prims.push(Prim::Rect {
        rect: [ml, mt, w - ml - mr, h - mt - mb],
        width: 0.35 * MM,
        stroke: Some(INK),
        fill: None,
    });
    // Viewports first (dimensions and leaders need them).
    for it in &sheet.items {
        if let Some((d, info)) = viewport_drawing(model, &it.kind, it.id) {
            drawings.push((it.id, d));
            viewports.push(info);
        }
    }
    let vp = |id: u64| viewports.iter().find(|v| v.id == id);
    // Every dimension before any is drawn: a number that goes outside keeps off the others.
    let mut readings: Vec<Option<Reading>> = sheet
        .items
        .iter()
        .map(|it| read_dimension(model, sheet, &viewports, &it.kind))
        .collect();
    let numbers: Vec<Option<Number>> = sheet
        .items
        .iter()
        .zip(&readings)
        .map(|(it, r)| match (&it.kind, r) {
            (ItemKind::Dimension { dim, offset, .. }, Some(r)) => {
                Some(number(*dim, r.paper.as_ref()?, *offset, &r.words, [w, h]))
            }
            _ => None,
        })
        .collect();
    let past = place_numbers(&numbers);
    for (n, it) in sheet.items.iter().enumerate() {
        let start = prims.len();
        let mut text_out = None;
        let mut points_out = None;
        let mut detached = false;
        let kind = match &it.kind {
            ItemKind::Viewport {
                rect,
                caption,
                border,
                ..
            } => {
                let info = vp(it.id).expect("drawn above");
                let d = &drawings
                    .iter()
                    .find(|(k, _)| *k == it.id)
                    .expect("drawn above")
                    .1;
                for f in &d.fills {
                    let rings: Vec<Vec<[f64; 2]>> = f
                        .rings
                        .iter()
                        .map(|r| {
                            let ring: Vec<DVec2> = r
                                .iter()
                                .map(|p| info.paper(DVec2::from_array(*p)))
                                .collect();
                            clip_ring(&ring, *rect)
                                .into_iter()
                                .map(|p| p.to_array())
                                .collect::<Vec<_>>()
                        })
                        .filter(|r| r.len() >= 3)
                        .collect();
                    if !rings.is_empty() {
                        let fill = model
                            .style()
                            .and_then(|s| s.section_fill_color)
                            .unwrap_or(crate::section::DEFAULT_FILL);
                        prims.push(Prim::Fill { rings, color: fill });
                    }
                }
                // Hidden lines under, cut lines over.
                let order = [
                    LineKind::Hidden,
                    LineKind::Edge,
                    LineKind::Profile,
                    LineKind::Cut,
                ];
                for kind in order {
                    for l in d.lines.iter().filter(|l| l.kind == kind) {
                        let (a, b) = (
                            info.paper(DVec2::from_array(l.a)),
                            info.paper(DVec2::from_array(l.b)),
                        );
                        if let Some((a, b)) = clip_line(a, b, *rect) {
                            let (width, dash, color) = match kind {
                                LineKind::Edge => (PEN_EDGE, None, INK),
                                LineKind::Profile => (PEN_PROFILE, None, INK),
                                LineKind::Cut => (PEN_CUT, None, INK),
                                LineKind::Hidden => (PEN_HIDDEN, Some([1.5 * MM, 1.0 * MM]), GREY),
                            };
                            prims.push(Prim::Line {
                                a: a.to_array(),
                                b: b.to_array(),
                                width,
                                dash,
                                color,
                            });
                        }
                    }
                }
                if let Some(p) = &info.problem {
                    prims.push(text(
                        DVec2::new(rect[0] + 2.0 * MM, rect[1] + 5.0 * MM),
                        &format!("Cannot draw: {p}"),
                        2.5 * MM,
                        Anchor::Start,
                        false,
                    ));
                }
                if *border {
                    prims.push(Prim::Rect {
                        rect: *rect,
                        width: PEN_THIN,
                        stroke: Some(INK),
                        fill: None,
                    });
                }
                if let Some(c) = caption.as_deref().filter(|c| !c.trim().is_empty()) {
                    let at = DVec2::new(rect[0], rect[1] + rect[3] + 4.5 * MM);
                    prims.push(text(at, c, 3.0 * MM, Anchor::Start, true));
                    let tw = text_width(c, 3.0 * MM, true);
                    prims.push(line(
                        at + DVec2::new(0.0, 1.2 * MM),
                        at + DVec2::new(tw, 1.2 * MM),
                        0.3 * MM,
                        INK,
                    ));
                }
                "viewport"
            }
            ItemKind::Dimension {
                dim, offset, style, ..
            } => {
                let read = readings[n].take();
                if let Some(r) = read {
                    points_out = Some(r.model.iter().map(|p| p.to_array()).collect());
                    detached = r.detached;
                    if let Some(p) = &r.paper {
                        dimension(&mut prims, *dim, p, *offset, *style, &r.words, past[n]);
                    }
                    text_out = Some(r.words);
                }
                "dimension"
            }
            ItemKind::Label {
                at,
                text: t,
                size,
                leader,
            } => {
                let at = DVec2::from_array(*at);
                let lines: Vec<&str> = t.lines().collect();
                let widest = lines
                    .iter()
                    .map(|l| text_width(l, *size, false))
                    .fold(0.0, f64::max);
                for (k, l) in lines.iter().enumerate() {
                    prims.push(text(
                        at + DVec2::new(0.0, *size * 1.25 * k as f64),
                        l,
                        *size,
                        Anchor::Start,
                        false,
                    ));
                }
                let target = match leader {
                    Some(LeaderEnd::Paper { at }) => Some(DVec2::from_array(*at)),
                    Some(LeaderEnd::Model {
                        viewport,
                        point,
                        anchor,
                    }) => {
                        let p = anchor
                            .as_ref()
                            .and_then(|a| model.anchor_point(a, *point))
                            .unwrap_or(*point);
                        vp(*viewport).and_then(|v| v.model_to_paper(DVec3::from_array(p)))
                    }
                    None => None,
                };
                if let Some(tip) = target {
                    // From the side of the first line nearer the target.
                    let mid_y = at.y - *size * 0.35;
                    let from = if tip.x < at.x + widest / 2.0 {
                        DVec2::new(at.x - 1.0 * MM, mid_y)
                    } else {
                        DVec2::new(at.x + widest + 1.0 * MM, mid_y)
                    };
                    let dir = (tip - from).normalize_or(DVec2::X);
                    prims.push(line(from, tip - dir * 1.2 * MM, PEN_THIN, INK));
                    prims.push(arrow(tip, dir));
                }
                "label"
            }
            ItemKind::Table {
                rect,
                columns,
                decimal,
                visible_only,
                title,
            } => {
                let rounding = if sheet.setup.units == PaperUnits::Millimetres
                    || matches!(fmt, LengthFormat::Millimetres { .. })
                {
                    Rounding::HalfMm
                } else {
                    Rounding::Sixteenth
                };
                let list = model.cut_list(&CutOptions {
                    rounding,
                    visible_only: *visible_only,
                });
                let t = crate::table::cut_table(&list, columns, *decimal);
                table(&mut prims, *rect, title.as_deref(), &t);
                "table"
            }
            ItemKind::Image { rect, path } => {
                // Contain-fit the image in its rectangle, keeping its aspect.
                let r = match model.textures().get(path) {
                    Some(img) if img.width > 0 && img.height > 0 => {
                        let aspect = f64::from(img.width) / f64::from(img.height);
                        let (mut iw, mut ih) = (rect[2], rect[2] / aspect);
                        if ih > rect[3] {
                            ih = rect[3];
                            iw = ih * aspect;
                        }
                        [
                            rect[0] + (rect[2] - iw) / 2.0,
                            rect[1] + (rect[3] - ih) / 2.0,
                            iw,
                            ih,
                        ]
                    }
                    _ => *rect,
                };
                prims.push(Prim::Image {
                    rect: r,
                    path: path.clone(),
                });
                "image"
            }
            ItemKind::Line {
                a,
                b,
                width,
                dashed,
            } => {
                prims.push(Prim::Line {
                    a: *a,
                    b: *b,
                    width: *width,
                    dash: dashed.then_some([2.0 * MM, 1.2 * MM]),
                    color: INK,
                });
                "line"
            }
            ItemKind::Rect { rect, width, fill } => {
                prims.push(Prim::Rect {
                    rect: *rect,
                    width: *width,
                    stroke: (*width > 0.0).then_some(INK),
                    fill: *fill,
                });
                "rect"
            }
        };
        let mut b = Bounds::default();
        if let Some(r) = it.kind.rect() {
            b.add([r[0], r[1]]);
            b.add([r[0] + r[2], r[1] + r[3]]);
        }
        for p in &prims[start..] {
            prim_bounds(p, &mut b);
        }
        items.push(ItemInfo {
            id: it.id,
            kind,
            bounds: b.rect(),
            text: text_out,
            points: points_out,
            detached,
            prims: [start, prims.len()],
        });
    }
    if sheet.setup.title.show {
        title_block(&mut prims, sheet, opts);
    }
    let mut hsh = StableHasher::default();
    hsh.tag("sheet-render");
    hsh.len(w);
    hsh.len(h);
    let json = serde_json::to_string(&prims).unwrap_or_default();
    hsh.tag(&json);
    for (_, d) in &drawings {
        hsh.tag(&d.hash);
    }
    Some(SheetRender {
        id,
        name: sheet.setup.name.clone(),
        size: [w, h],
        prims,
        items,
        viewports,
        drawings: drawings.into_iter().map(|(_, d)| d.hash).collect(),
        hash: format!("{:016x}", hsh.finish()),
    })
}

fn prim_bounds(p: &Prim, b: &mut Bounds) {
    match p {
        Prim::Line { a, b: e, .. } => {
            b.add(*a);
            b.add(*e);
        }
        Prim::Fill { rings, .. } => rings.iter().flatten().for_each(|q| b.add(*q)),
        Prim::Rect { rect, .. } | Prim::Image { rect, .. } => {
            b.add([rect[0], rect[1]]);
            b.add([rect[0] + rect[2], rect[1] + rect[3]]);
        }
        Prim::Text { .. } => text_corners(p).into_iter().flatten().for_each(|q| b.add(q)),
    }
}

/// The corners of a text's box in order round it, from the start of its baseline.
fn text_corners(p: &Prim) -> Option<[[f64; 2]; 4]> {
    let Prim::Text {
        at,
        text: t,
        size,
        anchor,
        angle,
        bold,
        max,
        ..
    } = p
    else {
        return None;
    };
    let w = max
        .unwrap_or(f64::INFINITY)
        .min(text_width(t, *size, *bold));
    let dx = match anchor {
        Anchor::Start => 0.0,
        Anchor::Middle => -w / 2.0,
        Anchor::End => -w,
    };
    let a = angle.to_radians();
    let (c, s) = (a.cos(), -a.sin());
    Some(
        [(dx, 0.0), (dx + w, 0.0), (dx + w, -size), (dx, -size)]
            .map(|(x, y)| [at[0] + x * c - y * s, at[1] + x * s + y * c]),
    )
}

/// How far a dimension's lines run past one another, and its number stands off its end.
const OVER: f64 = 1.6 * MM;
/// How far a dimension's number stands over its line.
const LIFT: f64 = 1.0 * MM;

/// The ends of a straight dimension's line, and the way it runs when they are on one spot.
fn straight(kind: DimKind, p: &[DVec2], offset: f64) -> Option<(DVec2, DVec2, DVec2)> {
    match kind {
        DimKind::Horizontal => {
            let y = p[0].y - offset;
            Some((DVec2::new(p[0].x, y), DVec2::new(p[1].x, y), DVec2::X))
        }
        DimKind::Vertical => {
            let x = p[0].x + offset;
            Some((DVec2::new(x, p[0].y), DVec2::new(x, p[1].y), DVec2::NEG_Y))
        }
        DimKind::Aligned => {
            let d = (p[1] - p[0]).normalize_or(DVec2::X);
            let n = DVec2::new(d.y, -d.x) * offset;
            Some((p[0] + n, p[1] + n, DVec2::X))
        }
        DimKind::Angular | DimKind::Radius | DimKind::Diameter => None,
    }
}

/// Whether `need` fits on a line from `a` to `b`. `LENGTH_EPS`: a length right at the limit
/// fits, whichever way it was rounded.
fn fits(a: DVec2, b: DVec2, need: f64) -> bool {
    a.distance(b) >= need - LENGTH_EPS
}

/// The stretch of its line a number is over, from the dimension outwards.
type Past = (DVec2, DVec2);

/// Where a dimension's number can go.
enum Number {
    /// It stays where it is drawn, with these corners.
    Stays([DVec2; 4]),
    /// It does not fit between the extension lines: past one end, the usual one first, with
    /// its corners there. One or two, those whose far end is on the page.
    Past(Vec<(Past, [DVec2; 4])>),
}

/// Where the number of the dimension at `p` can go on a sheet of size `page` (#197).
fn number(kind: DimKind, p: &[DVec2], offset: f64, words: &str, page: [f64; 2]) -> Number {
    let corners = |t: &Prim| text_corners(t).map(|c| c.map(DVec2::from_array));
    if let Some((a, b, axis)) = straight(kind, p, offset) {
        let wide = text_width(words, DIM_TEXT, false);
        if !fits(a, b, wide) {
            let along = (b - a).normalize_or(axis);
            let place = |end: DVec2, dir: DVec2| (end + dir * OVER, end + dir * (OVER + wide));
            let (at_a, at_b) = (place(a, -along), place(b, along));
            let forward = reads_along(along * wide);
            let top = DVec2::new(along.y, -along.x) * if forward { 1.0 } else { -1.0 };
            let top = top * (LIFT + DIM_TEXT);
            // Its far end is on the page, from the dimension line to the top of the number.
            let on_page = |n: &Past| {
                [n.1, n.1 + top]
                    .iter()
                    .all(|q| q.x >= 0.0 && q.y >= 0.0 && q.x <= page[0] && q.y <= page[1])
            };
            let spots: Vec<_> = if forward { [at_b, at_a] } else { [at_a, at_b] }
                .into_iter()
                .filter(on_page)
                .filter_map(|n| Some((n, corners(&text_along(n.0, n.1, words, LIFT))?)))
                .collect();
            if !spots.is_empty() {
                return Number::Past(spots);
            }
        }
    }
    let mut drawn = Vec::new();
    dimension(&mut drawn, kind, p, offset, DimStyle::Ticks, words, None);
    // A radius or diameter through three points on one line draws nothing: a box of no size.
    Number::Stays(drawn.iter().find_map(corners).unwrap_or([p[0]; 4]))
}

/// Whether two boxes (corners in order round them) overlap. Side by side is not over.
fn boxes_overlap(a: &[DVec2; 4], b: &[DVec2; 4]) -> bool {
    // Too far apart to touch: most pairs on a sheet.
    if a[0].distance(b[0]) > a[0].distance(a[2]) + b[0].distance(b[2]) {
        return false;
    }
    [a[1] - a[0], a[3] - a[0], b[1] - b[0], b[3] - b[0]]
        .iter()
        .all(|side| {
            // No words, no width: nothing is over it.
            let axis = side.normalize_or_zero();
            let run = |c: &[DVec2; 4]| {
                c.iter()
                    .map(|q| q.dot(axis))
                    .fold((f64::MAX, f64::MIN), |(lo, hi), v| (lo.min(v), hi.max(v)))
            };
            let (p, q) = (run(a), run(b));
            p.1.min(q.1) - p.0.max(q.0) > LENGTH_EPS
        })
}

/// The end each number that goes past one is past: the usual one, unless another dimension's
/// number is there and the other end is clear, or can be cleared by numbers that have a clear
/// end of their own to go to. With a number at both ends, the usual one.
fn place_numbers(numbers: &[Option<Number>]) -> Vec<Option<Past>> {
    // The places each number has, and the one it is at.
    let places: Vec<(usize, Vec<[DVec2; 4]>)> = numbers
        .iter()
        .enumerate()
        .filter_map(|(n, x)| match x.as_ref()? {
            Number::Stays(c) => Some((n, vec![*c])),
            Number::Past(s) => Some((n, s.iter().map(|(_, c)| *c).collect())),
        })
        .collect();
    let mut at = vec![0; places.len()];
    let on =
        |i: usize, k: usize, j: usize, l: usize| boxes_overlap(&places[i].1[k], &places[j].1[l]);
    // The numbers each could be on.
    let near: Vec<Vec<usize>> = (0..places.len())
        .map(|i| {
            let meet = |j: usize| {
                (0..places[i].1.len()).any(|k| (0..places[j].1.len()).any(|l| on(i, k, j, l)))
            };
            (0..places.len()).filter(|&j| j != i && meet(j)).collect()
        })
        .collect();
    // Where all are once number `i` is at its other end, each number in its way there at its own
    // other end, and so on. None where one cannot be: those that move are clear of every number,
    // or none moves.
    let send = |at: &[usize], i: usize| -> Option<Vec<usize>> {
        let mut then = at.to_vec();
        let mut went = vec![false; at.len()];
        (then[i], went[i]) = (1 - at[i], true);
        let mut next = vec![i];
        while let Some(i) = next.pop() {
            for &j in &near[i] {
                if !on(i, then[i], j, then[j]) {
                    continue;
                }
                if went[j] || places[j].1.len() < 2 {
                    return None;
                }
                (then[j], went[j]) = (1 - at[j], true);
                next.push(j);
            }
        }
        Some(then)
    };
    // Again until none moves, as a move can free a place. That ends: each leaves fewer numbers
    // on others, or as many and one more at its usual end. Last first, so of two that want one
    // place the one placed first usually has it.
    let two_ends: Vec<usize> = (0..places.len())
        .rev()
        .filter(|&i| places[i].1.len() == 2)
        .collect();
    let usual_clear = |at: &[usize], i: usize| near[i].iter().all(|&j| !on(i, 0, j, at[j]));
    let mut moved = true;
    while moved {
        moved = false;
        // Back to a usual end that is clear, until none is: a row can come back one by one, and
        // trying every stuck number again after each would be slow.
        while let Some(&i) = two_ends
            .iter()
            .find(|&&i| at[i] == 1 && usual_clear(&at, i))
        {
            at[i] = 0;
        }
        for &i in &two_ends {
            if at[i] == 0
                && !usual_clear(&at, i)
                && let Some(then) = send(&at, i)
            {
                at = then;
                moved = true;
            }
        }
    }
    let mut past = vec![None; numbers.len()];
    for ((n, _), k) in places.iter().zip(at) {
        if let Some(Number::Past(s)) = &numbers[*n] {
            past[*n] = Some(s[k].0);
        }
    }
    past
}

/// A dimension's lines, ends and text (paper points `p`).
///
/// A straight dimension's arrows and number go between its extension lines, each where it fits
/// (#197). Arrows that do not fit go outside and point in; ticks and dots take no room. A number
/// that does not fit goes `past` an end (`place_numbers`), or stays where neither end keeps it
/// on the page.
fn dimension(
    out: &mut Vec<Prim>,
    kind: DimKind,
    p: &[DVec2],
    offset: f64,
    style: DimStyle,
    words: &str,
    past: Option<Past>,
) {
    let gap = 1.2 * MM;
    // Extension line from a measured point to the dimension line.
    let ext = |out: &mut Vec<Prim>, from: DVec2, to: DVec2| {
        let d = to - from;
        let len = d.length();
        if len > gap {
            let u = d / len;
            out.push(line(from + u * gap, to + u * OVER, PEN_THIN, INK));
        }
    };
    if let Some((a, b, axis)) = straight(kind, p, offset) {
        ext(out, p[0], a);
        ext(out, p[1], b);
        let arrows_out = style == DimStyle::Arrows && !fits(a, b, 2.0 * ARROW);
        let along = (b - a).normalize_or(axis);
        // The line runs past an arrow outside by the arrow's length again, and under the number.
        let tail = if arrows_out { 2.0 * ARROW } else { 0.0 };
        let (mut start, mut stop) = (a - along * tail, b + along * tail);
        if let Some((_, far)) = past {
            if (far - stop).dot(along) > 0.0 {
                stop = far;
            } else if (far - start).dot(along) < 0.0 {
                start = far;
            }
        }
        out.push(line(start, stop, PEN_THIN, INK));
        if arrows_out {
            dim_end(out, a, along, style);
            dim_end(out, b, -along, style);
        } else {
            let u = (b - a).normalize_or(DVec2::X);
            dim_end(out, a, -u, style);
            dim_end(out, b, u, style);
        }
        let (from, to) = past.unwrap_or((a, b));
        out.push(text_along(from, to, words, LIFT));
        return;
    }
    match kind {
        DimKind::Horizontal | DimKind::Vertical | DimKind::Aligned => {}
        DimKind::Angular => {
            let r = offset.abs().max(4.0 * MM);
            let (a0, a1) = ((p[1] - p[0]).to_angle(), (p[2] - p[0]).to_angle());
            let mut sweep = a1 - a0;
            while sweep > std::f64::consts::PI {
                sweep -= std::f64::consts::TAU;
            }
            while sweep < -std::f64::consts::PI {
                sweep += std::f64::consts::TAU;
            }
            let at = |t: f64| p[0] + DVec2::from_angle(a0 + sweep * t) * r;
            let n = 24;
            for k in 0..n {
                out.push(line(
                    at(k as f64 / n as f64),
                    at((k + 1) as f64 / n as f64),
                    PEN_THIN,
                    INK,
                ));
            }
            let tangent = |t: f64| DVec2::from_angle(a0 + sweep * t).perp() * sweep.signum();
            dim_end(out, at(0.0), -tangent(0.0), style);
            dim_end(out, at(1.0), tangent(1.0), style);
            let mid = p[0] + DVec2::from_angle(a0 + sweep * 0.5) * (r + 3.0 * MM);
            out.push(Prim::Text {
                at: mid.to_array(),
                text: words.to_string(),
                size: DIM_TEXT,
                anchor: Anchor::Middle,
                angle: 0.0,
                bold: false,
                max: None,
                color: INK,
            });
        }
        DimKind::Radius | DimKind::Diameter => {
            let Some(c) = circumcentre(p[0], p[1], p[2]) else {
                return;
            };
            let d = (p[0] - c).normalize_or(DVec2::X);
            let r = c.distance(p[0]);
            let tip = c + d * r;
            let from = if kind == DimKind::Radius {
                c
            } else {
                c - d * r
            };
            let tail = tip + d * offset.abs().max(6.0 * MM);
            out.push(line(from, tail, PEN_THIN, INK));
            dim_end(out, tip, d, style);
            if kind == DimKind::Diameter {
                dim_end(out, from, -d, style);
            }
            out.push(text_along(tip, tail, words, 1.0 * MM));
        }
    }
}

/// A table in `rect`: a title row, a header row and the rows, as many as fit.
fn table(out: &mut Vec<Prim>, rect: [f64; 4], title: Option<&str>, t: &crate::table::Table) {
    let [x, y, w, h] = rect;
    let rows_wanted = t.rows.len() + 1 + usize::from(title.is_some()) + 1;
    let size = (h / rows_wanted as f64 / 1.7).clamp(1.4 * MM, 2.8 * MM);
    let row_h = size * 1.7;
    let total: f64 = t.weights.iter().sum::<f64>().max(1e-9);
    let mut col_x = vec![x];
    for wgt in &t.weights {
        col_x.push(col_x.last().unwrap() + w * wgt / total);
    }
    out.push(Prim::Rect {
        rect,
        width: PEN_THIN * 1.5,
        stroke: Some(INK),
        fill: None,
    });
    let mut at_y = y;
    if let Some(ti) = title {
        out.push(Prim::Text {
            at: [x + 1.5 * MM, at_y + row_h * 0.72],
            text: ti.to_string(),
            size: size * 1.1,
            anchor: Anchor::Start,
            angle: 0.0,
            bold: true,
            max: Some(w - 3.0 * MM),
            color: INK,
        });
        at_y += row_h;
        out.push(line(
            DVec2::new(x, at_y),
            DVec2::new(x + w, at_y),
            PEN_THIN,
            INK,
        ));
    }
    let cell = |out: &mut Vec<Prim>, k: usize, yy: f64, s: &str, bold: bool, color: [u8; 3]| {
        out.push(Prim::Text {
            at: [col_x[k] + 1.0 * MM, yy + row_h * 0.7],
            text: s.to_string(),
            size,
            anchor: Anchor::Start,
            angle: 0.0,
            bold,
            max: Some((col_x[k + 1] - col_x[k] - 2.0 * MM).max(0.0)),
            color,
        });
    };
    let header_top = at_y;
    for (k, hd) in t.header.iter().enumerate() {
        cell(out, k, at_y, hd, true, INK);
    }
    at_y += row_h;
    out.push(line(
        DVec2::new(x, at_y),
        DVec2::new(x + w, at_y),
        PEN_THIN,
        INK,
    ));
    let room = ((y + h - at_y) / row_h).floor().max(0.0) as usize;
    let shown = if t.rows.len() > room {
        room.saturating_sub(1)
    } else {
        t.rows.len()
    };
    for row in t.rows.iter().take(shown) {
        for (k, c) in row.iter().enumerate() {
            cell(out, k, at_y, c, false, INK);
        }
        at_y += row_h;
        if at_y < y + h - 1e-9 {
            out.push(line(
                DVec2::new(x, at_y),
                DVec2::new(x + w, at_y),
                PEN_THIN * 0.6,
                LIGHT,
            ));
        }
    }
    if shown < t.rows.len() {
        cell(
            out,
            0,
            at_y,
            &format!("... {} more parts", t.rows.len() - shown),
            false,
            GREY,
        );
    }
    for cx in &col_x[1..col_x.len() - 1] {
        out.push(line(
            DVec2::new(*cx, header_top),
            DVec2::new(*cx, y + h),
            PEN_THIN * 0.6,
            LIGHT,
        ));
    }
}

/// The title block in the bottom-right corner, inside the margins.
fn title_block(out: &mut Vec<Prim>, sheet: &Sheet, opts: &RenderOptions) {
    let s = &sheet.setup;
    let (w, h) = s.size();
    let [_, mr, mb, _] = s.margins;
    let metric = s.units == PaperUnits::Millimetres;
    let (bw, bh) = if metric {
        (95.0 * MM, 32.0 * MM)
    } else {
        (3.75 * IN, 1.25 * IN)
    };
    let (x, y) = (w - mr - bw, h - mb - bh);
    out.push(Prim::Rect {
        rect: [x, y, bw, bh],
        width: 0.35 * MM,
        stroke: Some(INK),
        fill: Some([255, 255, 255]),
    });
    let t = &s.title;
    let number = if t.sheet.is_empty() {
        if opts.count > 0 {
            format!("{} of {}", opts.number, opts.count)
        } else {
            String::new()
        }
    } else {
        t.sheet.clone()
    };
    let scale = if t.scale.is_empty() {
        scale_note(sheet)
    } else {
        t.scale.clone()
    };
    let title_h = bh * 0.34;
    let label = |out: &mut Vec<Prim>, at: DVec2, k: &str, v: &str, max: f64| {
        out.push(Prim::Text {
            at: [at.x, at.y + 2.0 * MM],
            text: k.to_uppercase(),
            size: 1.5 * MM,
            anchor: Anchor::Start,
            angle: 0.0,
            bold: false,
            max: Some(max),
            color: GREY,
        });
        out.push(Prim::Text {
            at: [at.x, at.y + 5.6 * MM],
            text: v.to_string(),
            size: 2.8 * MM,
            anchor: Anchor::Start,
            angle: 0.0,
            bold: false,
            max: Some(max),
            color: INK,
        });
    };
    label(out, DVec2::new(x + 1.5 * MM, y), "Title", "", bw - 3.0 * MM);
    out.push(Prim::Text {
        at: [x + 1.5 * MM, y + title_h - 1.6 * MM],
        text: if t.title.is_empty() {
            s.name.clone()
        } else {
            t.title.clone()
        },
        size: 4.6 * MM,
        anchor: Anchor::Start,
        angle: 0.0,
        bold: true,
        max: Some(bw - 3.0 * MM),
        color: INK,
    });
    out.push(line(
        DVec2::new(x, y + title_h),
        DVec2::new(x + bw, y + title_h),
        PEN_THIN,
        INK,
    ));
    let rows = [
        ("Project", t.project.as_str(), "Sheet", number.as_str()),
        ("Scale", scale.as_str(), "Date", t.date.as_str()),
        ("Drawn by", t.drawn_by.as_str(), "Rev", t.revision.as_str()),
    ];
    let row_h = (bh - title_h) / 3.0;
    let split = x + bw * 0.62;
    for (k, (a, av, b, bv)) in rows.iter().enumerate() {
        let ry = y + title_h + row_h * k as f64;
        if k > 0 {
            out.push(line(
                DVec2::new(x, ry),
                DVec2::new(x + bw, ry),
                PEN_THIN * 0.7,
                LIGHT,
            ));
        }
        label(
            out,
            DVec2::new(x + 1.5 * MM, ry - 0.6 * MM),
            a,
            av,
            split - x - 3.0 * MM,
        );
        label(
            out,
            DVec2::new(split + 1.5 * MM, ry - 0.6 * MM),
            b,
            bv,
            x + bw - split - 3.0 * MM,
        );
    }
    out.push(line(
        DVec2::new(split, y + title_h),
        DVec2::new(split, y + bh),
        PEN_THIN,
        INK,
    ));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clipping_to_a_viewport() {
        let r = [0.0, 0.0, 1.0, 1.0];
        let (a, b) = clip_line(DVec2::new(-1.0, 0.5), DVec2::new(2.0, 0.5), r).unwrap();
        assert_eq!((a, b), (DVec2::new(0.0, 0.5), DVec2::new(1.0, 0.5)));
        assert!(clip_line(DVec2::new(-1.0, 2.0), DVec2::new(2.0, 2.0), r).is_none());
        let sq = [
            DVec2::new(-0.5, -0.5),
            DVec2::new(0.5, -0.5),
            DVec2::new(0.5, 0.5),
            DVec2::new(-0.5, 0.5),
        ];
        let c = clip_ring(&sq, r);
        assert!((sawhorse_tessellate::signed_area(&c) - 0.25).abs() < 1e-12);
    }

    #[test]
    fn text_widths() {
        assert!((text_width("W", 1.0, false) - 0.944).abs() < 1e-12);
        assert!(text_width("72\"", 2.4 * MM, false) > 0.0);
    }

    const PAGE: [f64; 2] = [0.2794, 0.2159];
    const STRAIGHT: [DimKind; 3] = [DimKind::Horizontal, DimKind::Vertical, DimKind::Aligned];

    fn laid(kind: DimKind, p: &[DVec2], offset: f64, style: DimStyle, words: &str) -> Vec<Prim> {
        laid_on(PAGE, kind, p, offset, style, words)
    }

    /// A dimension alone on a sheet of size `page`.
    fn laid_on(
        page: [f64; 2],
        kind: DimKind,
        p: &[DVec2],
        offset: f64,
        style: DimStyle,
        words: &str,
    ) -> Vec<Prim> {
        let mut out = Vec::new();
        let past = place_numbers(&[Some(number(kind, p, offset, words, page))])[0];
        dimension(&mut out, kind, p, offset, style, words, past);
        out
    }

    /// Two points in the middle of the page that a dimension of `kind` reads `long` between.
    fn across(kind: DimKind, long: f64) -> [DVec2; 2] {
        let a = DVec2::new(0.14, 0.11);
        let b = match kind {
            DimKind::Horizontal => DVec2::new(long, 0.004),
            DimKind::Vertical => DVec2::new(0.004, -long),
            _ => DVec2::from_angle(-0.6) * long,
        };
        [a, a + b]
    }

    /// A straight dimension's ends on its line, worked out here and not by the code under test.
    fn ends(kind: DimKind, p: [DVec2; 2], offset: f64) -> [DVec2; 2] {
        match kind {
            DimKind::Horizontal => p.map(|q| DVec2::new(q.x, p[0].y - offset)),
            DimKind::Vertical => p.map(|q| DVec2::new(p[0].x + offset, q.y)),
            _ => {
                let d = (p[1] - p[0]).normalize();
                p.map(|q| q + DVec2::new(d.y, -d.x) * offset)
            }
        }
    }

    /// The four corners of the text in `prims` and the way it reads.
    fn text_box(prims: &[Prim]) -> ([DVec2; 4], DVec2) {
        let texts: Vec<_> = prims
            .iter()
            .filter_map(|p| match p {
                Prim::Text {
                    at,
                    text,
                    size,
                    anchor: Anchor::Middle,
                    angle,
                    ..
                } => Some((DVec2::from_array(*at), text, *size, angle.to_radians())),
                _ => None,
            })
            .collect();
        let [(at, words, size, angle)] = texts[..] else {
            panic!("{prims:?}");
        };
        let along = DVec2::new(angle.cos(), -angle.sin());
        let up = DVec2::new(along.y, -along.x) * size;
        let half = along * text_width(words, size, false) / 2.0;
        (
            [at - half, at + half, at + half + up, at - half + up],
            along,
        )
    }

    /// Every line and arrowhead edge `prims` draws.
    fn strokes(prims: &[Prim]) -> Vec<[DVec2; 2]> {
        let mut out = Vec::new();
        for p in prims {
            match p {
                Prim::Line { a, b, .. } => out.push([*a, *b].map(DVec2::from_array)),
                Prim::Fill { rings, .. } => {
                    let r = &rings[0];
                    out.extend(
                        (0..r.len()).map(|k| [r[k], r[(k + 1) % r.len()]].map(DVec2::from_array)),
                    );
                }
                _ => {}
            }
        }
        out
    }

    /// Whether anything drawn comes within `room` of the text's box.
    fn text_is_clear(prims: &[Prim], room: f64) -> bool {
        let (c, along) = text_box(prims);
        let up = DVec2::new(along.y, -along.x);
        let (w, h) = (c[0].distance(c[1]), c[0].distance(c[3]));
        strokes(prims).iter().all(|s| {
            let [a, b] = s.map(|q| DVec2::new((q - c[0]).dot(along), (q - c[0]).dot(up)));
            clip_line(a, b, [-room, -room, w + 2.0 * room, h + 2.0 * room]).is_none()
        })
    }

    /// The arrowheads as (tip, unit direction they point).
    fn heads(prims: &[Prim]) -> Vec<(DVec2, DVec2)> {
        prims
            .iter()
            .filter_map(|p| match p {
                Prim::Fill { rings, .. } if rings[0].len() == 3 => {
                    let [t, a, b] = [0, 1, 2].map(|k| DVec2::from_array(rings[0][k]));
                    Some((t, (t - (a + b) / 2.0).normalize()))
                }
                _ => None,
            })
            .collect()
    }

    #[test]
    fn issue_197_a_short_dimension_has_its_arrows_outside_and_its_number_past_the_end() {
        let mut seen = 0;
        for kind in STRAIGHT {
            // 0.5, 2 and 4 mm: neither the arrows nor the number fit.
            for (long, words) in [(5e-4, "20"), (2e-3, "20"), (4e-3, "3/4\"")] {
                for (turned, offset) in [
                    (false, 0.012),
                    (true, 0.012),
                    (false, -0.012),
                    (true, -0.012),
                ] {
                    let mut p = across(kind, long);
                    if turned {
                        p.reverse();
                    }
                    let what = format!("{kind:?} {long} {turned} {offset}");
                    let prims = laid(kind, &p, offset, DimStyle::Arrows, words);
                    let e = ends(kind, p, offset);
                    let mid = (e[0] + e[1]) / 2.0;
                    // The arrows touch the ends from outside and point at each other.
                    let h = heads(&prims);
                    assert_eq!(h.len(), 2, "{what}");
                    for (k, (tip, dir)) in h.iter().enumerate() {
                        assert!(tip.distance(e[k]) < 1e-12, "{what}: {tip} {}", e[k]);
                        assert!(dir.dot((mid - tip).normalize()) > 0.999, "{what}: {dir}");
                    }
                    // The number starts past the end it reads towards, on the line's own level.
                    let (c, along) = text_box(&prims);
                    let far = e[0].dot(along).max(e[1].dot(along));
                    let start = c[0].dot(along) - far;
                    assert!((1e-3..3e-3).contains(&start), "{what}: {start}");
                    let up = DVec2::new(along.y, -along.x);
                    assert!(((c[0] - mid).dot(up) - 1e-3).abs() < 1e-12, "{what}");
                    assert!(along.x > 1e-9 || along.y < 0.0, "{what}: reads upside down");
                    // Nothing runs through it, and the line reaches under all of it.
                    assert!(text_is_clear(&prims, 0.2e-3), "{what}: {prims:?}");
                    let reach = strokes(&prims)
                        .iter()
                        .filter(|s| s.iter().all(|q| (*q - mid).dot(up).abs() < 1e-12))
                        .map(|s| s.map(|q| q.dot(along)))
                        .fold([f64::MAX, f64::MIN], |r, s| {
                            [r[0].min(s[0]).min(s[1]), r[1].max(s[0]).max(s[1])]
                        });
                    assert!(reach[1] >= c[1].dot(along) - 1e-12, "{what}: {reach:?}");
                    // And past the arrow at the other end.
                    let near = e[0].dot(along).min(e[1].dot(along));
                    assert!(reach[0] < near - 2.4e-3 - 1e-3, "{what}: {reach:?}");
                    seen += 1;
                }
            }
        }
        assert_eq!(seen, 36);
    }

    #[test]
    fn issue_197_the_limit_is_two_arrows_or_the_number() {
        // "1" is narrower than two arrowheads (4.8 mm) and "11 1/4\"" is wider.
        for (words, limit) in [
            ("1", 4.8e-3),
            ("11 1/4\"", text_width("11 1/4\"", 2.4e-3, false)),
        ] {
            for kind in STRAIGHT {
                for (long, inside) in [
                    (limit + 1e-6, true),
                    // The same length worked out from other points can come out a hair under.
                    (limit, true),
                    (limit - 1e-12, true),
                    (limit - 1e-6, false),
                ] {
                    let p = across(kind, long);
                    let mut before = Vec::new();
                    dimension_before(&mut before, kind, &p, 0.012, DimStyle::Arrows, words);
                    let same = laid(kind, &p, 0.012, DimStyle::Arrows, words) == before;
                    assert_eq!(same, inside, "{words} {kind:?} {long}");
                }
            }
        }
    }

    #[test]
    fn issue_197_ticks_and_dots_stay_and_only_the_number_moves() {
        for kind in STRAIGHT {
            for style in [DimStyle::Ticks, DimStyle::Dots] {
                // Too short for arrows, but the number fits: as before.
                let p = across(kind, 4e-3);
                let mut before = Vec::new();
                dimension_before(&mut before, kind, &p, 0.012, style, "20");
                assert_eq!(
                    laid(kind, &p, 0.012, style, "20"),
                    before,
                    "{kind:?} {style:?}"
                );
                // The number does not fit: the ends are drawn as before, the line runs on under it.
                let p = across(kind, 1.5e-3);
                let mut before = Vec::new();
                dimension_before(&mut before, kind, &p, 0.012, style, "20");
                let now = laid(kind, &p, 0.012, style, "20");
                assert!(text_is_clear(&now, 0.2e-3), "{kind:?} {style:?}: {now:?}");
                assert!(!text_is_clear(&before, 0.2e-3), "{kind:?} {style:?}");
                assert_eq!(now.len(), before.len());
                let moved: Vec<usize> = (0..now.len()).filter(|&k| now[k] != before[k]).collect();
                assert_eq!(moved.len(), 2, "{kind:?} {style:?}: {moved:?}");
                assert!(matches!(now[moved[1]], Prim::Text { .. }));
                let run = |p: &Prim| strokes(std::slice::from_ref(p))[0];
                let (was, is) = (run(&before[moved[0]]), run(&now[moved[0]]));
                let (c, _) = text_box(&now);
                assert_eq!((0..2).filter(|&k| was[k] == is[k]).count(), 1);
                let far = if was[0] == is[0] { is[1] } else { is[0] };
                assert!(
                    (far.distance(c[1]) - 1e-3).abs() < 1e-12,
                    "{kind:?} {style:?}"
                );
            }
        }
    }

    #[test]
    fn issue_197_the_number_goes_past_the_other_end_where_it_would_leave_the_page() {
        for (kind, p, offset) in [
            (
                DimKind::Horizontal,
                [
                    DVec2::new(PAGE[0] - 6e-3, 0.1),
                    DVec2::new(PAGE[0] - 4e-3, 0.1),
                ],
                0.012,
            ),
            (
                DimKind::Vertical,
                [DVec2::new(0.1, 6e-3), DVec2::new(0.1, 4e-3)],
                0.012,
            ),
            (
                DimKind::Aligned,
                [
                    DVec2::new(PAGE[0] - 5e-3, 0.099),
                    DVec2::new(PAGE[0] - 3e-3, 0.097),
                ],
                0.0,
            ),
            // Down to the right, off the bottom.
            (
                DimKind::Aligned,
                [
                    DVec2::new(0.1, PAGE[1] - 5e-3),
                    DVec2::new(0.102, PAGE[1] - 3e-3),
                ],
                0.0,
            ),
            // Its points the other way round and off the right: the same end is refused.
            (
                DimKind::Horizontal,
                [
                    DVec2::new(PAGE[0] - 4e-3, 0.1),
                    DVec2::new(PAGE[0] - 6e-3, 0.1),
                ],
                0.012,
            ),
            // The baseline stays on the page and the top of the number does not.
            (
                DimKind::Aligned,
                [
                    DVec2::new(PAGE[0] - 7e-3, 0.1),
                    DVec2::new(PAGE[0] - 6e-3, 0.101),
                ],
                0.0,
            ),
        ] {
            for style in [DimStyle::Arrows, DimStyle::Ticks] {
                let prims = laid(kind, &p, offset, style, "20.5");
                let on =
                    |q: &DVec2| (0.0..=PAGE[0]).contains(&q.x) && (0.0..=PAGE[1]).contains(&q.y);
                let (c, along) = text_box(&prims);
                assert!(c.iter().all(on), "{kind:?}: {c:?}");
                assert!(text_is_clear(&prims, 0.2e-3), "{kind:?} {style:?}");
                let e = ends(kind, p, offset);
                assert!(
                    c[1].dot(along) < e[0].dot(along).min(e[1].dot(along)),
                    "{kind:?}"
                );
            }
        }
        // A number that ends 0.1 mm from the edge stays at the end it reads towards.
        let wide = text_width("20.5", 2.4e-3, false);
        let b = DVec2::new(PAGE[0] - 1e-4 - wide - 1.6e-3, 0.1);
        let prims = laid(
            DimKind::Horizontal,
            &[b - DVec2::X * 2e-3, b],
            0.012,
            DimStyle::Arrows,
            "20.5",
        );
        assert!(text_box(&prims).0[0].x > b.x);
        // Off the page past either end: the number stays where it was, on the page.
        let words = "a note much longer than the line it is on ".repeat(2);
        let p = [DVec2::new(0.065, 0.1), DVec2::new(0.145, 0.1)];
        let mut before = Vec::new();
        dimension_before(
            &mut before,
            DimKind::Horizontal,
            &p,
            0.012,
            DimStyle::Arrows,
            &words,
        );
        assert!(text_width(&words, 2.4e-3, false) > 0.08);
        let now = laid_on(
            [0.21, 0.297],
            DimKind::Horizontal,
            &p,
            0.012,
            DimStyle::Arrows,
            &words,
        );
        assert_eq!(now, before);
    }

    #[test]
    fn issue_197_a_number_that_fits_stays_and_so_do_arrows_that_fit() {
        for kind in STRAIGHT {
            for (long, words, arrows_stay) in [(4.7e-3, "3/4\"", false), (6e-3, "11 1/4\"", true)] {
                let p = across(kind, long);
                let mut before = Vec::new();
                dimension_before(&mut before, kind, &p, 0.012, DimStyle::Arrows, words);
                let now = laid(kind, &p, 0.012, DimStyle::Arrows, words);
                assert_eq!(
                    heads(&now) == heads(&before),
                    arrows_stay,
                    "{kind:?} {words}"
                );
                assert_eq!(
                    now.last() == before.last(),
                    !arrows_stay,
                    "{kind:?} {words}"
                );
                assert!(text_is_clear(&now, 0.2e-3), "{kind:?} {words}");
                // Past arrows that stay, the line runs on under the number and nowhere else.
                if arrows_stay {
                    let [was, is] = [&before, &now].map(|p| strokes(&p[2..3])[0]);
                    let (c, along) = text_box(&now);
                    let far = is.iter().find(|q| !was.contains(q)).unwrap();
                    assert_eq!(is.iter().filter(|q| was.contains(q)).count(), 1);
                    assert!((*far - c[1]).dot(along).abs() < 1e-12, "{kind:?} {far}");
                }
            }
        }
    }

    #[test]
    fn issue_197_boards_end_to_end_keep_each_number_over_its_own() {
        // Four 3/4 in boards at 1:4: too short for the arrows, long enough for the number.
        let long = 0.75 * 0.0254 / 4.0;
        let mut all = Vec::new();
        let mut texts = Vec::new();
        for k in 0..4 {
            let a = DVec2::new(0.1 + k as f64 * long, 0.1);
            let prims = laid(
                DimKind::Horizontal,
                &[a, a + DVec2::X * long],
                0.012,
                DimStyle::Arrows,
                "3/4\"",
            );
            let (c, _) = text_box(&prims);
            assert!(c[0].x > a.x && c[1].x < a.x + long, "{k}");
            texts.push(prims.last().unwrap().clone());
            all.extend(
                prims
                    .into_iter()
                    .filter(|p| !matches!(p, Prim::Text { .. })),
            );
        }
        for t in texts {
            let mut with = all.clone();
            with.push(t);
            assert!(text_is_clear(&with, 0.2e-3));
        }
    }

    #[test]
    fn issue_197_a_line_upright_but_for_rounding_has_its_number_at_the_top() {
        for lean in [0.0, 1e-16, 1e-15, 1e-14, 1e-13, -1e-14] {
            for turned in [false, true] {
                let mut p = [DVec2::new(0.1, 0.1), DVec2::new(0.1 + lean, 0.1025)];
                if turned {
                    p.reverse();
                }
                let prims = laid(DimKind::Aligned, &p, 0.012, DimStyle::Arrows, "20");
                let (c, along) = text_box(&prims);
                assert!(along.y < -0.999 && c[0].y < 0.1, "{lean} {turned}: {c:?}");
            }
        }
    }

    #[test]
    fn issue_197_a_dimension_that_reads_nothing_keeps_its_direction() {
        // Both points on one spot in this view: the arrows still meet along the dimension's axis.
        for (kind, axis) in [
            (DimKind::Horizontal, DVec2::X),
            (DimKind::Vertical, DVec2::Y),
        ] {
            let p = [DVec2::new(0.1, 0.1), DVec2::new(0.1, 0.1)];
            let prims = laid(kind, &p, 0.012, DimStyle::Arrows, "0");
            for (_, dir) in heads(&prims) {
                assert!(dir.dot(axis).abs() > 0.999, "{kind:?}: {dir}");
            }
            assert!(text_is_clear(&prims, 0.2e-3), "{kind:?}");
            // With no words and no arrows there is nothing to move.
            for style in [DimStyle::Ticks, DimStyle::Dots] {
                let mut before = Vec::new();
                dimension_before(&mut before, kind, &p, 0.012, style, "");
                assert_eq!(
                    laid(kind, &p, 0.012, style, ""),
                    before,
                    "{kind:?} {style:?}"
                );
            }
        }
    }

    /// A small fixed-seed generator (splitmix64), so the cases are the same on every run.
    struct Rng(u64);

    impl Rng {
        fn unit(&mut self) -> f64 {
            self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
            let mut z = self.0;
            z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
            z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
            ((z ^ (z >> 31)) >> 11) as f64 / (1u64 << 53) as f64
        }
    }

    /// A dimension of a sheet, for the tests of several together.
    type Dim = (DimKind, [DVec2; 2], f64, &'static str);

    /// The box of each dimension's number, all of them on one sheet, and the way it reads.
    fn boxes(dims: &[Dim]) -> Vec<([DVec2; 4], DVec2)> {
        let numbers: Vec<_> = dims
            .iter()
            .map(|(kind, p, offset, words)| Some(number(*kind, p, *offset, words, PAGE)))
            .collect();
        let past = place_numbers(&numbers);
        dims.iter()
            .zip(past)
            .map(|((kind, p, offset, words), past)| {
                let mut out = Vec::new();
                dimension(&mut out, *kind, p, *offset, DimStyle::Arrows, words, past);
                text_box(&out)
            })
            .collect()
    }

    /// Whether two numbers' boxes overlap, worked out here and not by the code under test.
    fn over_one_another(a: &([DVec2; 4], DVec2), b: &([DVec2; 4], DVec2)) -> bool {
        [a.1, a.1.perp(), b.1, b.1.perp()].iter().all(|axis| {
            let run = |c: &[DVec2; 4]| {
                c.iter()
                    .map(|q| q.dot(*axis))
                    .fold([f64::MAX, f64::MIN], |r, v| [r[0].min(v), r[1].max(v)])
            };
            let (p, q) = (run(&a.0), run(&b.0));
            p[1].min(q[1]) - p[0].max(q[0]) > 1e-9
        })
    }

    /// `long` dimensions end to end on one line, from the middle of the page on, the way `kind`
    /// reads.
    fn end_to_end(kind: DimKind, parts: &[(f64, &'static str)]) -> Vec<Dim> {
        let reads = match kind {
            DimKind::Horizontal => DVec2::X,
            DimKind::Vertical => DVec2::NEG_Y,
            _ => DVec2::from_angle(-0.6),
        };
        let mut at = DVec2::new(0.12, 0.12);
        parts
            .iter()
            .map(|&(long, words)| {
                let from = at;
                at += reads * long;
                (kind, [from, at], 0.0, words)
            })
            .collect()
    }

    #[test]
    fn issue_197_a_number_goes_past_the_end_with_no_other_dimensions_number() {
        // At 1:8: a 20 mm side, and a 160 mm bay whose number is in the first's way.
        let (side, bay) = ((2.5e-3, "20 mm"), (20e-3, "160 mm"));
        for kind in STRAIGHT {
            for (what, parts, short, after) in [
                ("none", vec![side], 0, true),
                ("before", vec![bay, side], 1, true),
                ("after", vec![side, bay], 0, false),
                // Past the usual end when both ends are taken.
                ("both", vec![bay, side, bay], 1, true),
            ] {
                for turned in [false, true] {
                    for reversed in [false, true] {
                        let mut dims = end_to_end(kind, &parts);
                        let mut n = short;
                        if turned {
                            dims.iter_mut().for_each(|d| d.1.reverse());
                        }
                        if reversed {
                            dims.reverse();
                            n = dims.len() - 1 - n;
                        }
                        let b = boxes(&dims);
                        let (c, along) = b[n];
                        let e = dims[n].1.map(|q| q.dot(along));
                        let is_after = c[0].dot(along) > e[0].max(e[1]);
                        let is_before = c[1].dot(along) < e[0].min(e[1]);
                        let what = format!("{kind:?} {what} {turned} {reversed}");
                        assert_eq!((is_before, is_after), (!after, after), "{what}");
                        let hit = (0..b.len()).any(|k| k != n && over_one_another(&b[k], &b[n]));
                        assert_eq!(hit, parts.len() == 3, "{what}");
                    }
                }
            }
        }
    }

    #[test]
    fn issue_197_a_number_takes_its_other_end_to_leave_one_for_a_neighbour() {
        // The first of the two sides would take the place the second needs: its other end has the
        // bay's number. 12 mm between the two is room for one number and not for both.
        for kind in STRAIGHT {
            let row = end_to_end(
                kind,
                &[
                    (2.5e-3, "20 mm"),
                    (12e-3, ""),
                    (2.5e-3, "20 mm"),
                    (20e-3, "160 mm"),
                ],
            );
            let dims = [row[0], row[2], row[3]];
            for order in [[0, 1, 2], [1, 0, 2], [2, 1, 0], [2, 0, 1]] {
                let b = boxes(&order.map(|k| dims[k]));
                for (i, j) in [(0, 1), (0, 2), (1, 2)] {
                    assert!(!over_one_another(&b[i], &b[j]), "{kind:?} {order:?}");
                }
            }
        }
    }

    #[test]
    fn issue_197_a_number_keeps_off_every_kind_of_number() {
        // A side whose usual place is taken by a number across it, by an angle's, by one that is
        // longer than its line and stays, by a radius's.
        let side = [DVec2::new(0.1, 0.1), DVec2::new(0.1025, 0.1)];
        let at = DVec2::new(0.108, 0.098);
        let long = "a note much longer than the line it is on, on and on past each edge of the paper it is on, so neither end has room for any of it at this size";
        let mut others: Vec<(DimKind, Vec<DVec2>, f64, &str)> = vec![
            (
                DimKind::Aligned,
                vec![at + DVec2::new(-0.01, 0.01), at + DVec2::new(0.01, -0.01)],
                0.0,
                "160 mm",
            ),
            (
                DimKind::Vertical,
                vec![at + DVec2::Y * 0.03, at - DVec2::Y * 0.03],
                0.0,
                long,
            ),
        ];
        // An angle's number is 3 mm outside its arc; a radius's over its leader.
        let c = at - DVec2::X * 0.013;
        others.push((
            DimKind::Angular,
            vec![c, c + DVec2::from_angle(0.5), c + DVec2::from_angle(-0.5)],
            0.01,
            "57 deg",
        ));
        let c = at - DVec2::X * 0.02;
        others.push((
            DimKind::Radius,
            [0.0f64, 2.0, 4.0]
                .map(|t| c + DVec2::from_angle(t) * 0.015)
                .to_vec(),
            0.012,
            "R 15",
        ));
        for (kind, p, offset, words) in others {
            for first in [true, false] {
                let mut numbers = vec![
                    Some(number(DimKind::Horizontal, &side, 0.0, "20 mm", PAGE)),
                    None,
                    Some(number(kind, &p, offset, words, PAGE)),
                ];
                if !first {
                    numbers.reverse();
                }
                let past = place_numbers(&numbers);
                let (mine, other) = if first {
                    (past[0], past[2])
                } else {
                    (past[2], past[0])
                };
                assert!(other.is_none() && past[1].is_none(), "{kind:?} moved");
                assert!(mine.unwrap().1.x < side[0].x, "{kind:?} {first}: {mine:?}");
            }
        }
    }

    #[test]
    fn issue_197_a_number_with_one_end_on_the_page_goes_there_whatever_is_there() {
        // At the right edge, with a bay's number where the only end on the page is.
        let x = PAGE[0] - 6e-3;
        let dims: [Dim; 2] = [
            (
                DimKind::Horizontal,
                [DVec2::new(x, 0.1), DVec2::new(x + 2.5e-3, 0.1)],
                0.0,
                "20 mm",
            ),
            (
                DimKind::Horizontal,
                [DVec2::new(x - 12e-3, 0.1), DVec2::new(x, 0.1)],
                0.0,
                "96 mm",
            ),
        ];
        let b = boxes(&dims);
        assert!(b[0].0[1].x < x && over_one_another(&b[0], &b[1]));
    }

    #[test]
    fn issue_197_a_turned_texts_box_has_all_four_corners() {
        // Reads up the page to the right: (0.6, -0.8), its top to the left, (-0.8, -0.6).
        let (along, up) = (DVec2::new(0.6, -0.8), DVec2::new(-0.8, -0.6));
        let at = DVec2::new(0.1, 0.1);
        let t = text_along(at - along * 5e-3, at + along * 5e-3, "20 mm", LIFT);
        let half = along * text_width("20 mm", DIM_TEXT, false) / 2.0;
        let foot = at + up * LIFT;
        let top = up * DIM_TEXT;
        let want = [
            foot - half,
            foot + half,
            foot + half + top,
            foot - half + top,
        ];
        for (got, want) in text_corners(&t).unwrap().into_iter().zip(want) {
            assert!(
                DVec2::from_array(got).distance(want) < 1e-12,
                "{got:?} {want}"
            );
        }
        assert!(text_corners(&line(at, at + half, PEN_THIN, INK)).is_none());
    }

    #[test]
    fn issue_197_boxes_overlap_when_no_side_parts_them() {
        let square = |x: f64, y: f64, turn: f64| {
            let (u, v) = (DVec2::from_angle(turn), DVec2::from_angle(turn).perp());
            let at = DVec2::new(x, y);
            [at, at + u, at + u + v, at + v].map(|q| q * MM)
        };
        let still = square(0.0, 0.0, 0.0);
        // Turned 45 degrees, its lowest corner out from the other's corner: over it along both of
        // the other's sides, and parted by one of its own.
        let diamond = |out: f64| square(1.0 + out, 1.0 + out - 0.7, 0.25 * std::f64::consts::PI);
        for (other, over) in [
            (square(0.5, 0.5, 0.0), true),
            (square(0.0, 0.0, 0.0), true),
            // Side by side, and one above the other.
            (square(1.0, 0.0, 0.0), false),
            (square(0.0, 1.0, 0.0), false),
            (square(0.999, 0.0, 0.0), true),
            (diamond(0.0), true),
            (diamond(0.6), false),
            // No size: no words.
            ([DVec2::splat(0.5 * MM); 4], false),
        ] {
            assert_eq!(boxes_overlap(&still, &other), over, "{other:?}");
            assert_eq!(boxes_overlap(&other, &still), over, "{other:?}");
        }
    }

    #[test]
    fn issue_197_no_number_is_left_on_another_with_a_clear_end() {
        // Three sides with no way to keep all three apart. The first's other end is clear: it
        // goes there, and one pair is left on each other, not two.
        let side = |x: f64, long: f64, up: f64| {
            let a = DVec2::new(0.1 + x * MM, 0.1 - up * MM);
            (
                DimKind::Horizontal,
                [a, a + DVec2::X * long * MM],
                0.0,
                "20 mm",
            )
        };
        let dims = [
            side(10.0, 2.5, 2.0),
            side(22.0, 2.5, 2.0),
            side(16.0, 1.5, 0.0),
        ];
        for order in [
            [0, 1, 2],
            [0, 2, 1],
            [1, 0, 2],
            [1, 2, 0],
            [2, 0, 1],
            [2, 1, 0],
        ] {
            let b = boxes(&order.map(|k| dims[k]));
            let first = order.iter().position(|&k| k == 0).unwrap();
            let on: Vec<_> = [(0, 1), (0, 2), (1, 2)]
                .into_iter()
                .filter(|&(i, j)| over_one_another(&b[i], &b[j]))
                .collect();
            assert_eq!(on.len(), 1, "{order:?}");
            assert!(on[0].0 != first && on[0].1 != first, "{order:?} {on:?}");
        }
    }

    #[test]
    fn issue_197_what_says_nothing_is_in_no_ones_way() {
        let side = [DVec2::new(0.1, 0.1), DVec2::new(0.1025, 0.1)];
        let mine = || Some(number(DimKind::Horizontal, &side, 0.0, "20 mm", PAGE));
        let usual = place_numbers(&[mine()])[0];
        assert!(usual.unwrap().1.x > side[1].x);
        // One with no words, right where the number goes.
        let there = [DVec2::new(0.104, 0.1), DVec2::new(0.11, 0.1)];
        let empty = number(DimKind::Horizontal, &there, 0.0, "", PAGE);
        assert_eq!(place_numbers(&[mine(), Some(empty)])[0], usual);
        // A radius through three points on one line has no centre, and draws nothing.
        let line = [0.0, 1.0, 2.0].map(|t| DVec2::new(0.104 + t * 1e-3, 0.098));
        for kind in [DimKind::Radius, DimKind::Diameter] {
            let none = number(kind, &line, 0.01, "R 15", PAGE);
            assert_eq!(place_numbers(&[mine(), Some(none)])[0], usual, "{kind:?}");
        }
    }

    #[test]
    fn issue_197_the_top_of_a_number_counts_its_lift_over_the_line() {
        // Up the page 2.5 mm: the number is to the left of the line, 1 mm off it and 2.4 high.
        for (x, other) in [(3.5e-3, false), (3.3e-3, true)] {
            let p = [DVec2::new(x, 5e-3), DVec2::new(x, 2.5e-3)];
            let far = |n: Number| match n {
                Number::Past(s) => s.len(),
                Number::Stays(_) => 0,
            };
            // Neither end is on the page where its top is not.
            let n = far(number(DimKind::Vertical, &p, 0.0, "3/4", PAGE));
            assert_eq!(n == 0, other, "{x}");
        }
    }

    #[test]
    fn issue_197_which_end_each_number_takes() {
        // Places as stretches of one line: `[from, to]`.
        let bx = |r: [f64; 2]| {
            [(r[0], 0.0), (r[1], 0.0), (r[1], 1.0), (r[0], 1.0)].map(|(x, y)| DVec2::new(x, y) * MM)
        };
        let ends = |s: &[[f64; 2]]| {
            let spot = |r: &[f64; 2]| ((bx(*r)[0], bx(*r)[1]), bx(*r));
            Some(Number::Past(s.iter().map(spot).collect()))
        };
        let taken = |numbers: &[Option<Number>]| -> Vec<Option<f64>> {
            let past = place_numbers(numbers);
            past.iter()
                .map(|p| p.map(|p| (p.0.x / MM).round()))
                .collect()
        };
        // Beside a number and not on it, the usual end is free.
        let stays = Some(Number::Stays(bx([0.0, 1.0])));
        assert_eq!(
            taken(&[stays, ends(&[[1.0, 2.0], [5.0, 6.0]])]),
            [None, Some(1.0)]
        );
        // The first has one end. The second's other end has the third's number, which has no end
        // clear of it: a number at both ends, so its usual one.
        assert_eq!(
            taken(&[
                ends(&[[0.0, 1.0]]),
                ends(&[[0.0, 1.0], [10.0, 12.0]]),
                ends(&[[10.0, 11.0], [11.0, 12.0]]),
            ]),
            [Some(0.0), Some(0.0), Some(10.0)]
        );
        // Either end of the first takes both of another's: it goes past its usual one, and so do
        // they.
        assert_eq!(
            taken(&[
                ends(&[[0.0, 2.0], [10.0, 12.0]]),
                ends(&[[0.0, 1.0], [1.0, 2.0]]),
                ends(&[[10.0, 11.0], [11.0, 12.0]]),
            ]),
            [Some(0.0), Some(0.0), Some(10.0)]
        );
    }

    #[test]
    fn issue_197_the_first_placed_of_two_has_its_usual_end() {
        // Two sides on lines 2 mm apart, less than a number is high: both want the right.
        let side = |up: f64| {
            let a = DVec2::new(0.1, 0.1 - up);
            (
                DimKind::Horizontal,
                [a, a + DVec2::X * 2.5e-3],
                0.0,
                "20 mm",
            )
        };
        for dims in [[side(0.0), side(2e-3)], [side(2e-3), side(0.0)]] {
            let b = boxes(&dims);
            assert!(b[0].0[0].x > 0.1025 && b[1].0[1].x < 0.1, "{b:?}");
        }
    }

    #[test]
    fn issue_197_no_number_lies_on_another_where_there_is_room_for_all() {
        let mut rng = Rng(1970);
        let mut rand = || rng.unit();
        let (mut room, mut none, mut beside) = (0, 0, 0);
        for n in 0..6000 {
            // Two to seven dimensions along a line or two, some with a gap before them.
            let kind = STRAIGHT[n % 3];
            let count = 2 + (rand() * 6.0) as usize;
            let mut parts = Vec::new();
            for _ in 0..count {
                parts.push((if rand() < 0.5 { 0.0 } else { rand() * 14e-3 }, ""));
                parts.push(if rand() < 0.75 {
                    (
                        1e-3 + rand() * 4e-3,
                        ["20 mm", "3/4\"", "18.5"][(rand() * 3.0) as usize],
                    )
                } else {
                    (12e-3 + rand() * 10e-3, "160 mm")
                });
            }
            let mut dims: Vec<Dim> = end_to_end(kind, &parts)
                .into_iter()
                .filter(|d| !d.3.is_empty())
                .collect();
            for d in &mut dims {
                if rand() < 0.2 {
                    d.2 = 2e-3;
                }
            }
            for k in (1..dims.len()).rev() {
                dims.swap(k, (rand() * (k + 1) as f64) as usize);
            }
            let got = boxes(&dims);
            let clash = |b: &[([DVec2; 4], DVec2)]| {
                (0..b.len()).any(|i| (0..i).any(|j| over_one_another(&b[i], &b[j])))
            };
            // Every way of putting the numbers that move, tried one after the other.
            let spots: Vec<Vec<([DVec2; 4], DVec2)>> = dims
                .iter()
                .zip(&got)
                .map(|(d, g)| match number(d.0, &d.1, d.2, d.3, PAGE) {
                    Number::Stays(_) => vec![*g],
                    Number::Past(s) => s.iter().map(|(_, c)| (*c, g.1)).collect(),
                })
                .collect();
            let ways: usize = spots.iter().map(Vec::len).product();
            let possible = (0..ways).any(|mut w| {
                let pick: Vec<_> = spots
                    .iter()
                    .map(|s| {
                        let k = w % s.len();
                        w /= s.len();
                        s[k]
                    })
                    .collect();
                !clash(&pick)
            });
            if possible {
                assert!(!clash(&got), "{kind:?} {dims:?}");
                room += 1;
            } else {
                none += 1;
            }
            // On another or not, no number breaks the rule: past its other end it is clear, and
            // it is past its usual one where that is clear, or neither is.
            for i in 0..dims.len() {
                let [usual, other] = spots[i][..] else {
                    continue;
                };
                let clear = |x: &([DVec2; 4], DVec2)| {
                    (0..dims.len()).all(|j| j == i || !over_one_another(x, &got[j]))
                };
                let want = if !clear(&usual) && clear(&other) {
                    other
                } else {
                    usual
                };
                assert_eq!(got[i].0, want.0, "{kind:?} {dims:?}");
            }
            // A number none of whose neighbours could ever reach it is past its usual end.
            for i in 0..dims.len() {
                let alone = (0..dims.len()).filter(|&j| j != i).all(|j| {
                    spots[j]
                        .iter()
                        .all(|b| spots[i].iter().all(|a| !over_one_another(a, b)))
                });
                if alone {
                    assert_eq!(got[i].0, boxes(&dims[i..=i])[0].0, "{kind:?} {dims:?}");
                    beside += 1;
                }
            }
        }
        println!("{room} rows with room, {none} without, {beside} numbers alone");
        assert!(
            room > 1000 && none > 500 && beside > 500,
            "{room} {none} {beside}"
        );
    }

    #[test]
    fn issue_197_every_dimension_that_fits_draws_as_before() {
        let mut rng = Rng(197);
        let mut rand = || rng.unit();
        let kinds = [
            DimKind::Horizontal,
            DimKind::Vertical,
            DimKind::Aligned,
            DimKind::Angular,
            DimKind::Radius,
            DimKind::Diameter,
        ];
        let words = [
            "1",
            "20",
            "3/4\"",
            "36\"",
            "11 1/4\"",
            "2'-11 1/4\"",
            "see detail A",
            "?",
            "NTS",
        ];
        let (mut same, mut moved, mut round) = (0, 0, 0);
        for n in 0..30_000 {
            let kind = kinds[n % 6];
            let style =
                [DimStyle::Arrows, DimStyle::Ticks, DimStyle::Dots][(rand() * 3.0) as usize];
            let text = words[(rand() * 9.0) as usize];
            let size = 10f64.powf(-4.0 + 3.0 * rand());
            let at = DVec2::new(0.09 + 0.1 * rand(), 0.09 + 0.03 * rand());
            let p: Vec<DVec2> = (0..3)
                .map(|_| at + DVec2::new(rand() - 0.5, rand() - 0.5) * size)
                .collect();
            let offset = (rand() - 0.5) * 0.06;
            let mut before = Vec::new();
            dimension_before(&mut before, kind, &p, offset, style, text);
            let now = laid(kind, &p, offset, style, text);
            if n % 6 >= 3 {
                // An angle, a radius and a diameter have no extension lines to fit between.
                assert_eq!(now, before, "{kind:?} {p:?}");
                round += 1;
                continue;
            }
            let e = ends(kind, [p[0], p[1]], offset);
            let arrows = if style == DimStyle::Arrows {
                4.8e-3
            } else {
                0.0
            };
            let need = text_width(text, 2.4e-3, false).max(arrows);
            if e[0].distance(e[1]) >= need {
                assert_eq!(now, before, "{kind:?} {p:?}");
                same += 1;
            } else {
                assert_ne!(now, before, "{kind:?} {p:?}");
                let stays = e[0].distance(e[1]) >= text_width(text, 2.4e-3, false);
                assert_eq!(now.last() == before.last(), stays, "{kind:?} {p:?} {text}");
                assert!(
                    stays || text_is_clear(&now, 0.2e-3),
                    "{kind:?} {p:?} {offset} {style:?} {text}"
                );
                moved += 1;
            }
        }
        println!("{same} fit, {moved} do not, {round} round");
        assert!(
            same > 4000 && moved > 4000 && round == 15_000,
            "{same} {moved} {round}"
        );
    }

    /// `dimension` as it was before #197, for the comparison.
    fn dimension_before(
        out: &mut Vec<Prim>,
        kind: DimKind,
        p: &[DVec2],
        offset: f64,
        style: DimStyle,
        words: &str,
    ) {
        let gap = 1.2 * MM;
        let over = 1.6 * MM;
        // Extension line from a measured point to the dimension line.
        let ext = |out: &mut Vec<Prim>, from: DVec2, to: DVec2| {
            let d = to - from;
            let len = d.length();
            if len > gap {
                let u = d / len;
                out.push(line(from + u * gap, to + u * over, PEN_THIN, INK));
            }
        };
        let linear = |out: &mut Vec<Prim>, a: DVec2, b: DVec2| {
            out.push(line(a, b, PEN_THIN, INK));
            let u = (b - a).normalize_or(DVec2::X);
            dim_end(out, a, -u, style);
            dim_end(out, b, u, style);
            out.push(text_along(a, b, words, 1.0 * MM));
        };
        match kind {
            DimKind::Horizontal => {
                let y = p[0].y - offset;
                let (a, b) = (DVec2::new(p[0].x, y), DVec2::new(p[1].x, y));
                ext(out, p[0], a);
                ext(out, p[1], b);
                linear(out, a, b);
            }
            DimKind::Vertical => {
                let x = p[0].x + offset;
                let (a, b) = (DVec2::new(x, p[0].y), DVec2::new(x, p[1].y));
                ext(out, p[0], a);
                ext(out, p[1], b);
                linear(out, a, b);
            }
            DimKind::Aligned => {
                let d = (p[1] - p[0]).normalize_or(DVec2::X);
                let n = DVec2::new(d.y, -d.x) * offset;
                let (a, b) = (p[0] + n, p[1] + n);
                ext(out, p[0], a);
                ext(out, p[1], b);
                linear(out, a, b);
            }
            DimKind::Angular => {
                let r = offset.abs().max(4.0 * MM);
                let (a0, a1) = ((p[1] - p[0]).to_angle(), (p[2] - p[0]).to_angle());
                let mut sweep = a1 - a0;
                while sweep > std::f64::consts::PI {
                    sweep -= std::f64::consts::TAU;
                }
                while sweep < -std::f64::consts::PI {
                    sweep += std::f64::consts::TAU;
                }
                let at = |t: f64| p[0] + DVec2::from_angle(a0 + sweep * t) * r;
                let n = 24;
                for k in 0..n {
                    out.push(line(
                        at(k as f64 / n as f64),
                        at((k + 1) as f64 / n as f64),
                        PEN_THIN,
                        INK,
                    ));
                }
                let tangent = |t: f64| DVec2::from_angle(a0 + sweep * t).perp() * sweep.signum();
                dim_end(out, at(0.0), -tangent(0.0), style);
                dim_end(out, at(1.0), tangent(1.0), style);
                let mid = p[0] + DVec2::from_angle(a0 + sweep * 0.5) * (r + 3.0 * MM);
                out.push(Prim::Text {
                    at: mid.to_array(),
                    text: words.to_string(),
                    size: DIM_TEXT,
                    anchor: Anchor::Middle,
                    angle: 0.0,
                    bold: false,
                    max: None,
                    color: INK,
                });
            }
            DimKind::Radius | DimKind::Diameter => {
                let Some(c) = circumcentre(p[0], p[1], p[2]) else {
                    return;
                };
                let d = (p[0] - c).normalize_or(DVec2::X);
                let r = c.distance(p[0]);
                let tip = c + d * r;
                let from = if kind == DimKind::Radius {
                    c
                } else {
                    c - d * r
                };
                let tail = tip + d * offset.abs().max(6.0 * MM);
                out.push(line(from, tail, PEN_THIN, INK));
                dim_end(out, tip, d, style);
                if kind == DimKind::Diameter {
                    dim_end(out, from, -d, style);
                }
                out.push(text_along(tip, tail, words, 1.0 * MM));
            }
        }
    }
}
