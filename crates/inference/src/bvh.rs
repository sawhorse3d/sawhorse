//! A small bounding-volume hierarchy over axis-aligned boxes (ADR-0001: our own BVH, no
//! `bvh` crate). Built by median split on the longest axis; queried with a box predicate,
//! so the same tree answers "what does this ray hit" and "what passes within N pixels of
//! this ray" (the predicate inflates each node by the pixel size at its far corner).

use crate::geom::Aabb;

const LEAF: usize = 4;

#[derive(Debug, Clone, PartialEq)]
struct Node {
    bb: Aabb,
    /// Children (internal node) or the item range `start..start + count` (leaf).
    left: u32,
    right: u32,
    start: u32,
    count: u32,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Bvh {
    nodes: Vec<Node>,
    items: Vec<u32>,
    boxes: Vec<Aabb>,
}

/// Working space of [`Bvh::build`] and [`Bvh::rebuild`].
struct Build<'a> {
    boxes: &'a [Aabb],
    /// Marks the items going to the left child of the node being split.
    left: Vec<bool>,
    tmp: Vec<u32>,
    /// The tree being rebuilt and how to read it ([`Bvh::rebuild`]).
    old: Option<Old<'a>>,
    /// Nodes copied from the old tree.
    copied: usize,
}

/// The tree a [`Bvh::rebuild`] copies from.
struct Old<'a> {
    bvh: &'a Bvh,
    /// Its item `o` is item `map[o]` now ([`NONE`]: gone).
    map: &'a [u32],
    /// Items and nodes under each node.
    size: Vec<u32>,
    span: Vec<u32>,
}

/// No item: an old item that is gone ([`Bvh::rebuild`]).
pub const NONE: u32 = u32::MAX;

/// The nodes and items of a tree being made ([`Bvh::build_sorted`]).
struct Out {
    nodes: Vec<Node>,
    items: Vec<u32>,
}

impl Out {
    /// Whether old node `o` holds exactly the items `order` (renumbered), using
    /// `st.left` as scratch marks (left clear).
    fn same_items(st: &mut Build, order: &[u32], o: u32) -> bool {
        let Some(old) = st.old.as_ref() else {
            return false;
        };
        let nd = &old.bvh.nodes[o as usize];
        if old.size[o as usize] as usize != order.len() || nd.count > 0 {
            return false;
        }
        let s = nd.start as usize;
        let olds = &old.bvh.items[s..s + order.len()];
        for &i in order {
            st.left[i as usize] = true;
        }
        let same = olds.iter().all(|&x| {
            let i = old.map[x as usize];
            i != NONE && st.left[i as usize]
        });
        for &i in order {
            st.left[i as usize] = false;
        }
        same
    }

    /// One node over `start..end`: `by[k][start..end]` are its items in order along axis
    /// `k`; `was` the old tree's node in the same place, if any. Its items as the reference
    /// holds them when it makes the node (its parent's sort) are `by[a][start..end]` for
    /// `from` `Some(a)`, the axis its parent split along, and `items[start..end]` (index
    /// order) for the root.
    ///
    /// Lane 114 (#156): read there, not copied out for each node. A node reads its items
    /// (the box fold, the comparison with the old tree's node, a leaf's copy) before it
    /// writes any list. Its partition then writes the other two lists in `start..end` and
    /// skips the list it splits along, the one both its children read. The left child's
    /// whole subtree writes only `start..mid` of the lists, and a subtree copied from the
    /// old tree writes only nodes and items. So each child's range of the list it reads is
    /// as its parent sorted it when the child is made.
    fn split_sorted(
        &mut self,
        st: &mut Build,
        by: &mut [Vec<u32>; 3],
        from: Option<usize>,
        start: usize,
        end: usize,
        was: Option<u32>,
    ) -> u32 {
        let order: &[u32] = match from {
            Some(a) => &by[a][start..end],
            None => &self.items[start..end],
        };
        let bb = order
            .iter()
            .fold(Aabb::EMPTY, |acc, &i| acc.union(st.boxes[i as usize]));
        let id = self.nodes.len() as u32;
        // The same items as the old node here, and the same box: copy its subtree.
        if let Some(o) = was
            && end - start > LEAF
            && st
                .old
                .as_ref()
                .is_some_and(|old| same_box(&old.bvh.nodes[o as usize].bb, &bb))
            && Out::same_items(st, order, o)
            && let Some(old) = st.old.as_ref()
        {
            let (o, span) = (o as usize, old.span[o as usize] as usize);
            let os = old.bvh.nodes[o].start as usize;
            for nd in &old.bvh.nodes[o..o + span] {
                let inner = nd.count == 0;
                self.nodes.push(Node {
                    bb: nd.bb,
                    left: if inner { nd.left - o as u32 + id } else { 0 },
                    right: if inner { nd.right - o as u32 + id } else { 0 },
                    start: nd.start - os as u32 + start as u32,
                    count: nd.count,
                });
            }
            for (k, &x) in old.bvh.items[os..os + (end - start)].iter().enumerate() {
                self.items[start + k] = old.map[x as usize];
            }
            st.copied += span;
            return id;
        }
        self.nodes.push(Node {
            bb,
            left: 0,
            right: 0,
            start: start as u32,
            count: (end - start) as u32,
        });
        if end - start <= LEAF {
            // The root's items are already in index order.
            if let Some(a) = from {
                self.items[start..end].copy_from_slice(&by[a][start..end]);
            }
            return id;
        }
        let ext = bb.max - bb.min;
        let axis = if ext.x >= ext.y && ext.x >= ext.z {
            0
        } else if ext.y >= ext.z {
            1
        } else {
            2
        };
        let mid = (start + end) / 2;
        for &i in &by[axis][start..mid] {
            st.left[i as usize] = true;
        }
        for (k, list) in by.iter_mut().enumerate() {
            if k == axis {
                continue;
            }
            // Stable partition: the left half's items first, each half in its axis order.
            // Lane 114: in one pass, the left half's items moved down in place (never past
            // the one being read) and the right half's set aside, then put after them.
            let list = &mut list[start..end];
            st.tmp.clear();
            let mut w = 0;
            for r in 0..list.len() {
                let i = list[r];
                if st.left[i as usize] {
                    list[w] = i;
                    w += 1;
                } else {
                    st.tmp.push(i);
                }
            }
            list[w..].copy_from_slice(&st.tmp);
        }
        for &i in &by[axis][start..mid] {
            st.left[i as usize] = false;
        }
        // The old node's children, where the old tree split here too.
        let (wl, wr) = match (was, st.old.as_ref()) {
            (Some(o), Some(old)) if old.bvh.nodes[o as usize].count == 0 => {
                let nd = &old.bvh.nodes[o as usize];
                (Some(nd.left), Some(nd.right))
            }
            _ => (None, None),
        };
        // The children start from this node's sort (along `axis`), as in the reference.
        let l = self.split_sorted(st, by, Some(axis), start, mid, wl);
        let r = self.split_sorted(st, by, Some(axis), mid, end, wr);
        let node = &mut self.nodes[id as usize];
        node.left = l;
        node.right = r;
        node.count = 0;
        id
    }
}

/// Lane 108: each axis's items in order (box centre, then index), as a build sorts them
/// first. A scene cache keeps them, so the next tree over mostly the same boxes does not
/// sort them again ([`Bvh::rebuild`]).
#[derive(Debug, Clone, Default)]
pub struct Orders([Vec<u32>; 3]);

impl Orders {
    pub fn heap_bytes(&self) -> usize {
        self.0.iter().map(|v| v.capacity() * 4).sum()
    }
}

/// The same box, bit for bit.
fn same_box(a: &Aabb, b: &Aabb) -> bool {
    a.min.to_array().map(f64::to_bits) == b.min.to_array().map(f64::to_bits)
        && a.max.to_array().map(f64::to_bits) == b.max.to_array().map(f64::to_bits)
}

/// Items `v`, given in ascending index order, in order along `axis` (box centre, ties by
/// index).
///
/// Lane 114 (#156): the same order as [`sort_along_reference`] (the lane 108 sort, kept for
/// the tests), without a comparison that reads two boxes. Each item's centre is read once
/// and becomes its [`total_order_key`], whose numeric order is the centre's order by
/// `f64::total_cmp`; then a least-significant-byte-first radix sort over the key's eight
/// bytes orders them. Each pass is stable, so items with equal keys stay in the order they
/// came in, ascending index: ties by index, as the reference breaks them. A byte that every
/// key has the same moves nothing and is skipped.
fn sort_along(boxes: &[Aabb], v: &mut [u32], axis: usize) {
    debug_assert!(
        v.windows(2).all(|w| w[0] < w[1]),
        "items in ascending order"
    );
    let n = v.len();
    let mut keys: Vec<u64> = v
        .iter()
        .map(|&i| total_order_key(boxes[i as usize].centre()[axis]))
        .collect();
    // How many keys have each value of each byte (byte 0 the lowest).
    let mut count = [[0usize; 256]; 8];
    for &k in &keys {
        for (d, c) in count.iter_mut().enumerate() {
            c[(k >> (8 * d)) as usize & 0xff] += 1;
        }
    }
    if count.iter().all(|c| c.contains(&n)) {
        // Every key the same (or no item): the order is the index order given.
        return;
    }
    let mut items = v.to_vec();
    let (mut keys2, mut items2) = (vec![0u64; n], vec![0u32; n]);
    for (d, c) in count.iter_mut().enumerate() {
        if c.contains(&n) {
            continue;
        }
        // Where each byte value's run starts, then each item to the end of its run.
        let mut at = 0;
        for x in c.iter_mut() {
            let k = *x;
            *x = at;
            at += k;
        }
        for (&k, &i) in keys.iter().zip(&items) {
            let b = (k >> (8 * d)) as usize & 0xff;
            keys2[c[b]] = k;
            items2[c[b]] = i;
            c[b] += 1;
        }
        std::mem::swap(&mut keys, &mut keys2);
        std::mem::swap(&mut items, &mut items2);
    }
    v.copy_from_slice(&items);
}

/// Lane 114: `x` as an unsigned number in the order `f64::total_cmp` puts it (negative NaN,
/// negative infinity, ..., -0.0, +0.0, ..., infinity, NaN): a negative number's bits all
/// turned over, a positive one's sign bit set.
fn total_order_key(x: f64) -> u64 {
    let b = x.to_bits();
    if b >> 63 == 1 { !b } else { b | (1 << 63) }
}

/// The sort before lane 114, a comparison reading both boxes. Kept so the tests can show
/// [`sort_along`] gives the same order.
#[cfg(test)]
fn sort_along_reference(boxes: &[Aabb], v: &mut [u32], axis: usize) {
    v.sort_unstable_by(|&a, &b| {
        boxes[a as usize].centre()[axis]
            .total_cmp(&boxes[b as usize].centre()[axis])
            .then(a.cmp(&b))
    });
}

impl Bvh {
    /// Build over `boxes` (item `i` has box `boxes[i]`). Deterministic.
    ///
    /// Lane 108 (#156): the same tree as [`Bvh::build_reference`] (the build before it,
    /// kept for the tests), node for node and item for item, built in O(n log n) instead
    /// of sorting every node's items again: the items are sorted once along each axis (by
    /// box centre, ties by index, the order a node's sort gives), and each split hands its
    /// halves those orders by a stable partition. A node's box is folded over its items in
    /// the order the reference has them when it makes the node (its parent's sort), so even
    /// a signed zero comes out the same.
    pub fn build(boxes: &[Aabb]) -> Bvh {
        Bvh::build_owned(boxes.to_vec())
    }

    /// [`Bvh::build`] over boxes it keeps (not copied).
    pub fn build_owned(boxes: Vec<Aabb>) -> Bvh {
        let n = boxes.len();
        let mut by = [0, 1, 2].map(|axis| {
            let mut v: Vec<u32> = (0..n as u32).collect();
            sort_along(&boxes, &mut v, axis);
            v
        });
        Bvh::build_sorted(boxes, &mut by, None).0
    }

    /// [`Bvh::build_owned`], and the axis orders it started from (for a later
    /// [`Bvh::rebuild`]).
    pub fn build_keeping(boxes: Vec<Aabb>) -> (Bvh, Orders) {
        let n = boxes.len();
        let by = [0, 1, 2].map(|axis| {
            let mut v: Vec<u32> = (0..n as u32).collect();
            sort_along(&boxes, &mut v, axis);
            v
        });
        let orders = Orders(by.clone());
        let mut by = by;
        (Bvh::build_sorted(boxes, &mut by, None).0, orders)
    }

    /// Lane 108 (#156): the tree [`Bvh::build`] makes over `boxes`, made from `old` (a
    /// tree over earlier boxes, with the orders it started from) where it can be: old item
    /// `o` is item `map[o]` now, or gone ([`NONE`]). The old items that stay must keep their
    /// order and their boxes bit for bit; then their axis orders need no sort (the new
    /// items are sorted and merged in), and every subtree whose items are the same set as
    /// the old tree's subtree in the same place, with the same box, is copied (renumbered)
    /// instead of split again: a subtree is a function of its set of items (their boxes and
    /// their order by index), and its own box is checked. When the map breaks either rule
    /// (a caller's mistake) it is a full [`Bvh::build`]. Returns the tree, its orders and
    /// how many nodes were copied.
    pub fn rebuild(
        boxes: Vec<Aabb>,
        old: &Bvh,
        orders: &Orders,
        map: &[u32],
    ) -> (Bvh, Orders, usize) {
        let n = boxes.len();
        let full = |boxes: Vec<Aabb>| {
            let (b, o) = Bvh::build_keeping(boxes);
            (b, o, 0)
        };
        if map.len() != old.boxes.len() || orders.0.iter().any(|v| v.len() != map.len()) {
            return full(boxes);
        }
        let mut taken = vec![false; n];
        let mut last: Option<u32> = None;
        for (o, &i) in map.iter().enumerate() {
            if i == NONE {
                continue;
            }
            if i as usize >= n
                || last.is_some_and(|l| i <= l)
                || !same_box(&old.boxes[o], &boxes[i as usize])
            {
                return full(boxes);
            }
            taken[i as usize] = true;
            last = Some(i);
        }
        let fresh: Vec<u32> = (0..n as u32).filter(|&i| !taken[i as usize]).collect();
        drop(taken);
        let bx = &boxes;
        let key = |i: u32, axis: usize| bx[i as usize].centre()[axis];
        let by = [0, 1, 2].map(|axis| {
            let mut b = fresh.clone();
            sort_along(bx, &mut b, axis);
            // Merge the old order (renumbered: still in order, the map keeps order) with
            // the new items' order.
            let mut out = Vec::with_capacity(n);
            let mut bi = b.into_iter().peekable();
            for i in orders.0[axis]
                .iter()
                .map(|&o| map[o as usize])
                .filter(|&i| i != NONE)
            {
                while let Some(&j) = bi.peek() {
                    if key(j, axis)
                        .total_cmp(&key(i, axis))
                        .then(j.cmp(&i))
                        .is_lt()
                    {
                        out.push(j);
                        bi.next();
                    } else {
                        break;
                    }
                }
                out.push(i);
            }
            out.extend(bi);
            out
        });
        let kept = Orders(by.clone());
        // Items and nodes under each old node (children come after their parent).
        let m = old.nodes.len();
        let (mut size, mut span) = (vec![0u32; m], vec![1u32; m]);
        for k in (0..m).rev() {
            let nd = &old.nodes[k];
            if nd.count > 0 || m == 1 {
                size[k] = nd.count;
            } else {
                let (l, r) = (nd.left as usize, nd.right as usize);
                size[k] = size[l] + size[r];
                span[k] = 1 + span[l] + span[r];
            }
        }
        let mut by = by;
        let (b, copied) = Bvh::build_sorted(
            boxes,
            &mut by,
            Some(Old {
                bvh: old,
                map,
                size,
                span,
            }),
        );
        (b, kept, copied)
    }

    /// The tree over `boxes` from their axis orders `by` (partitioned in place), copying
    /// from `old` where it can. Returns the tree and the nodes copied.
    fn build_sorted(boxes: Vec<Aabb>, by: &mut [Vec<u32>; 3], old: Option<Old>) -> (Bvh, usize) {
        let n = boxes.len();
        let mut out = Out {
            // Lane 114: room for exactly the tree's nodes (its shape depends on `n` alone,
            // and a copied subtree has the shape it replaces), so the list never grows.
            nodes: Vec::with_capacity(Bvh::nodes_for(n)),
            items: (0..n as u32).collect(),
        };
        let mut copied = 0;
        if n > 0 {
            let root_old = old
                .as_ref()
                .filter(|o| !o.bvh.nodes.is_empty())
                .map(|_| 0u32);
            let mut st = Build {
                boxes: &boxes,
                left: vec![false; n],
                // The right half of a node at most (lane 114).
                tmp: Vec::with_capacity(n - n / 2),
                old,
                copied: 0,
            };
            // The root's items are in index order (`items` as made above).
            out.split_sorted(&mut st, by, None, 0, n, root_old);
            copied = st.copied;
        }
        let b = Bvh {
            nodes: out.nodes,
            items: out.items,
            boxes,
        };
        (b, copied)
    }

    /// The build before lane 108: every node sorts its own items. Kept so the tests can
    /// show [`Bvh::build`] makes the same tree.
    #[cfg(test)]
    pub(crate) fn build_reference(boxes: &[Aabb]) -> Bvh {
        let mut b = Bvh {
            nodes: Vec::new(),
            items: (0..boxes.len() as u32).collect(),
            boxes: boxes.to_vec(),
        };
        if !boxes.is_empty() {
            let n = boxes.len();
            b.split(boxes, 0, n);
        }
        b
    }

    /// One node of [`Bvh::build_reference`].
    #[cfg(test)]
    fn split(&mut self, boxes: &[Aabb], start: usize, end: usize) -> u32 {
        let bb = self.items[start..end]
            .iter()
            .fold(Aabb::EMPTY, |acc, &i| acc.union(boxes[i as usize]));
        let id = self.nodes.len() as u32;
        self.nodes.push(Node {
            bb,
            left: 0,
            right: 0,
            start: start as u32,
            count: (end - start) as u32,
        });
        if end - start <= LEAF {
            return id;
        }
        let ext = bb.max - bb.min;
        let axis = if ext.x >= ext.y && ext.x >= ext.z {
            0
        } else if ext.y >= ext.z {
            1
        } else {
            2
        };
        self.items[start..end].sort_by(|&a, &b| {
            boxes[a as usize].centre()[axis]
                .total_cmp(&boxes[b as usize].centre()[axis])
                .then(a.cmp(&b))
        });
        let mid = (start + end) / 2;
        let l = self.split(boxes, start, mid);
        let r = self.split(boxes, mid, end);
        let node = &mut self.nodes[id as usize];
        node.left = l;
        node.right = r;
        node.count = 0;
        id
    }

    /// Visit every item whose own box and enclosing node boxes pass `accept` (in ascending
    /// item order, so results are deterministic).
    pub fn query(&self, accept: impl Fn(&Aabb) -> bool, mut visit: impl FnMut(usize)) {
        if self.nodes.is_empty() {
            return;
        }
        let mut found: Vec<u32> = Vec::new();
        let mut stack = vec![0u32];
        while let Some(n) = stack.pop() {
            let node = &self.nodes[n as usize];
            if !accept(&node.bb) {
                continue;
            }
            if node.count > 0 {
                let s = node.start as usize;
                found.extend(
                    self.items[s..s + node.count as usize]
                        .iter()
                        .filter(|&&i| accept(&self.boxes[i as usize])),
                );
            } else {
                stack.push(node.right);
                stack.push(node.left);
            }
        }
        found.sort_unstable();
        for i in found {
            visit(i as usize);
        }
    }

    pub fn len(&self) -> usize {
        self.items.len()
    }

    /// Bytes a tree over `n` items holds, its lists exactly as long as they need to be:
    /// what a scene cache weighs before the tree is made (lane 108). Allocates nothing and
    /// never wraps: past `usize::MAX` it is `usize::MAX`.
    pub fn bytes_for(n: usize) -> usize {
        Bvh::nodes_for(n)
            .saturating_mul(std::mem::size_of::<Node>())
            .saturating_add(
                n.saturating_mul(std::mem::size_of::<u32>() + std::mem::size_of::<Aabb>()),
            )
    }

    /// Nodes in a tree over `n` items ([`Bvh::build`]'s splits: a node of more than
    /// [`LEAF`] items has children of `n / 2` and `n - n / 2`). The sizes on one level of
    /// the tree are at most two, `lo` and `lo + 1` (their halves are again `lo / 2` and
    /// `lo / 2 + 1`), so a level is two sizes and how many nodes have each.
    fn nodes_for(n: usize) -> usize {
        if n == 0 {
            return 0;
        }
        // This level: `count[0]` nodes of `lo` items and `count[1]` of `lo + 1`.
        let (mut lo, mut count) = (n, [1usize, 0]);
        let mut total = 0usize;
        loop {
            let half = lo / 2;
            let mut next = [0usize; 2];
            for (k, &c) in count.iter().enumerate() {
                if c == 0 {
                    continue;
                }
                total = total.saturating_add(c);
                // `lo + k` without overflow: `k` is 1 only below the first level.
                let size = lo.saturating_add(k);
                if size <= LEAF {
                    continue;
                }
                for child in [size / 2, size - size / 2] {
                    let slot = usize::from(child != half);
                    next[slot] = next[slot].saturating_add(c);
                }
            }
            if next == [0, 0] {
                return total;
            }
            (lo, count) = (half, next);
        }
    }

    /// [`Bvh::nodes_for`] as lane 108 first wrote it (a recursion with a memo), kept so a
    /// test holds the two to the same value.
    #[cfg(test)]
    fn nodes_for_memo(n: usize) -> usize {
        fn nodes(n: usize, memo: &mut std::collections::HashMap<usize, usize>) -> usize {
            if n == 0 {
                return 0;
            }
            if n <= LEAF {
                return 1;
            }
            if let Some(&k) = memo.get(&n) {
                return k;
            }
            let k = 1 + nodes(n / 2, memo) + nodes(n - n / 2, memo);
            memo.insert(n, k);
            k
        }
        nodes(n, &mut Default::default())
    }

    /// Nodes in the tree.
    pub fn node_count(&self) -> usize {
        self.nodes.len()
    }

    /// The boxes it was built over.
    pub fn boxes(&self) -> &[Aabb] {
        &self.boxes
    }

    /// Bytes its lists hold (their capacity), for memory accounting (lane 108).
    pub fn heap_bytes(&self) -> usize {
        self.nodes.capacity() * std::mem::size_of::<Node>()
            + self.items.capacity() * std::mem::size_of::<u32>()
            + self.boxes.capacity() * std::mem::size_of::<Aabb>()
    }

    pub fn is_empty(&self) -> bool {
        self.items.is_empty()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::geom::Ray;
    use glam::DVec3;

    #[test]
    fn finds_exactly_the_boxes_a_ray_crosses() {
        // A 10 x 10 grid of unit boxes on z = 0, one per cell.
        let boxes: Vec<Aabb> = (0..100)
            .map(|i| {
                let (x, y) = ((i % 10) as f64, (i / 10) as f64);
                Aabb::of(&[DVec3::new(x, y, 0.0), DVec3::new(x + 0.9, y + 0.9, 0.1)])
            })
            .collect();
        let bvh = Bvh::build(&boxes);
        assert_eq!(bvh.len(), 100);
        let ray = Ray::new(DVec3::new(3.5, 7.5, 5.0), DVec3::NEG_Z).unwrap();
        let mut hits = Vec::new();
        bvh.query(|b| b.hit_by(&ray), |i| hits.push(i));
        assert_eq!(hits, vec![73]);
        // Brute force agrees for a slanted ray.
        let ray = Ray::new(DVec3::new(-1.0, 0.45, 0.05), DVec3::new(1.0, 0.3, 0.0)).unwrap();
        let mut got = Vec::new();
        bvh.query(|b| b.hit_by(&ray), |i| got.push(i));
        let want: Vec<usize> = (0..100).filter(|&i| boxes[i].hit_by(&ray)).collect();
        assert_eq!(got, want);
        assert!(!got.is_empty());
    }

    /// A small fixed-seed generator (splitmix64), so the cases are the same on every run.
    struct Mix(u64);
    impl Mix {
        fn next(&mut self) -> u64 {
            self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
            let mut z = self.0;
            z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
            z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
            z ^ (z >> 31)
        }
        fn below(&mut self, n: u64) -> u64 {
            self.next() % n
        }
        /// A coordinate: mostly on a coarse grid (so centres tie), some signed zeros, some
        /// large, some small and irregular.
        fn coord(&mut self) -> f64 {
            match self.below(8) {
                0 => 0.0,
                1 => -0.0,
                2 => (self.below(2001) as f64 - 1000.0) * 1e4,
                3 => (self.next() as f64 / u64::MAX as f64 - 0.5) * 1e-3,
                _ => (self.below(9) as f64 - 4.0) * 0.25,
            }
        }
    }

    /// Lane 108: the O(n log n) build makes exactly the reference's tree (nodes, their
    /// boxes bit for bit, items and their order) for boxes with tied centres, signed zeros,
    /// points, huge and tiny coordinates, and every count up to a few leaves and beyond.
    #[test]
    fn the_fast_build_makes_the_reference_tree() {
        let mut r = Mix(20_261_201);
        let mut sizes: Vec<usize> = (0..=40).collect();
        sizes.extend([63, 64, 65, 127, 128, 129, 500, 1000, 2047, 4096]);
        let mut cases = 0;
        for &n in &sizes {
            for _ in 0..12 {
                let boxes: Vec<Aabb> = (0..n)
                    .map(|_| {
                        let p = DVec3::new(r.coord(), r.coord(), r.coord());
                        let q = if r.below(4) == 0 {
                            p
                        } else {
                            DVec3::new(r.coord(), r.coord(), r.coord())
                        };
                        Aabb::of(&[p, q])
                    })
                    .collect();
                let fast = Bvh::build(&boxes);
                let slow = Bvh::build_reference(&boxes);
                assert_eq!(format!("{fast:?}"), format!("{slow:?}"), "{n} boxes");
                assert_eq!(fast, slow);
                cases += 1;
            }
        }
        assert_eq!(cases, sizes.len() * 12);
    }

    fn random_boxes(r: &mut Mix, n: usize) -> Vec<Aabb> {
        (0..n)
            .map(|_| {
                let p = DVec3::new(r.coord(), r.coord(), r.coord());
                let q = if r.below(4) == 0 {
                    p
                } else {
                    DVec3::new(r.coord(), r.coord(), r.coord())
                };
                Aabb::of(&[p, q])
            })
            .collect()
    }

    /// Lane 108: a rebuild from the tree before an edit is exactly the tree a fresh build
    /// makes (nodes, boxes, items, and the orders kept for the next), for edits that drop,
    /// add and change boxes anywhere, one run of boxes or many, and it copies most of the
    /// tree when the edit is small. A map that breaks its rules (out of order, a box that
    /// changed) gives a full build, still the same tree.
    #[test]
    fn a_rebuild_makes_the_fresh_tree() {
        let mut r = Mix(108);
        let (mut cases, mut copied_small, mut nodes_small) = (0, 0, 0);
        for case in 0..600 {
            let n = [3usize, 5, 9, 17, 40, 100, 300, 1000][case % 8];
            let old = random_boxes(&mut r, n);
            let (old_tree, orders) = Bvh::build_keeping(old.clone());
            // Pieces of the old list: each kept (maybe), dropped, or replaced.
            let mut now: Vec<Aabb> = Vec::new();
            let mut map = vec![NONE; n];
            let small = case % 3 != 0;
            let mut o = 0;
            while o < n {
                let run = 1 + r.below(if small { 50 } else { 8 }) as usize;
                let what = if small { r.below(20) } else { r.below(4) };
                for k in o..(o + run).min(n) {
                    match what {
                        0 => {}
                        1 => now.extend(random_boxes(&mut r, 1)),
                        _ => {
                            map[k] = now.len() as u32;
                            now.push(old[k]);
                        }
                    }
                }
                if r.below(6) == 0 {
                    let add = r.below(5) as usize;
                    now.extend(random_boxes(&mut r, add));
                }
                o += run;
            }
            let (got, got_orders, copied) = Bvh::rebuild(now.clone(), &old_tree, &orders, &map);
            let (want, want_orders) = Bvh::build_keeping(now.clone());
            assert_eq!(format!("{got:?}"), format!("{want:?}"), "case {case}");
            assert_eq!(got_orders.0, want_orders.0, "case {case}");
            if small && n >= 300 {
                copied_small += copied;
                nodes_small += want.nodes.len();
            }
            // Rules broken: the same tree, by a full build.
            if let Some(k) = map.iter().position(|&i| i != NONE) {
                let mut bad = map.clone();
                if let Some(k2) = bad.iter().rposition(|&i| i != NONE)
                    && k2 != k
                {
                    bad.swap(k, k2);
                    let (b, _, c) = Bvh::rebuild(now.clone(), &old_tree, &orders, &bad);
                    assert_eq!(c, 0, "out of order: no copy");
                    assert_eq!(format!("{b:?}"), format!("{want:?}"));
                }
                let mut moved = now.clone();
                moved[map[k] as usize] = moved[map[k] as usize].inflate(1e-9);
                let (b, _, c) = Bvh::rebuild(moved.clone(), &old_tree, &orders, &map);
                assert_eq!(c, 0, "a box changed: no copy");
                assert_eq!(format!("{b:?}"), format!("{:?}", Bvh::build(&moved)));
            }
            cases += 1;
        }
        assert_eq!(cases, 600);
        assert!(
            copied_small > 0,
            "{copied_small} of {nodes_small} nodes copied"
        );
    }

    /// Lane 108: boxes in clusters (the triangles of parts in a model), one cluster moved
    /// a little: most of the tree is copied, and it is the fresh tree.
    #[test]
    fn moving_one_cluster_copies_most_of_the_tree() {
        let part = |x: f64, y: f64| -> Vec<Aabb> {
            (0..12)
                .map(|k| {
                    let a = DVec3::new(x + 0.01 * k as f64, y, 0.0);
                    Aabb::of(&[a, a + DVec3::new(0.05, 0.05, 0.1)])
                })
                .collect()
        };
        let mut old = Vec::new();
        for i in 0..20 {
            for j in 0..20 {
                old.extend(part(i as f64 * 0.3, j as f64 * 0.3));
            }
        }
        let (tree, orders) = Bvh::build_keeping(old.clone());
        for moved in [0usize, 77, 210, 399] {
            let mut now = old.clone();
            let mut map: Vec<u32> = (0..old.len() as u32).collect();
            let (i, j) = (moved / 20, moved % 20);
            let fresh = part(i as f64 * 0.3 + 0.001, j as f64 * 0.3);
            for k in 0..12 {
                now[moved * 12 + k] = fresh[k];
                map[moved * 12 + k] = NONE;
            }
            let (got, _, copied) = Bvh::rebuild(now.clone(), &tree, &orders, &map);
            let want = Bvh::build(&now);
            assert_eq!(format!("{got:?}"), format!("{want:?}"), "part {moved}");
            assert!(
                copied * 10 > want.nodes.len() * 8,
                "part {moved}: {copied} of {} nodes copied",
                want.nodes.len()
            );
        }
    }

    /// Lane 108, pass 2: a subtree is copied only when its box is the old one bit for bit.
    /// The box is folded over the items in the order the parent's split gives, and where
    /// two of them meet at a signed zero that order can decide its sign. Here the left
    /// half keeps its five items while the parent's split turns from x to y, which reverses
    /// their order; the lowest z of the half is -0.0 on one item and +0.0 on another. Then
    /// the same for boxes with NaN, infinities, signed zeros and equal boxes, edited at
    /// random: every rebuild is the reference build.
    #[test]
    fn a_subtree_is_copied_only_with_the_same_box() {
        let bx = |x: f64, y: f64, z: f64, w: f64, h: f64| {
            Aabb::of(&[DVec3::new(x, y, z), DVec3::new(x + w, y + h, 2.0)])
        };
        let left: Vec<Aabb> = (0..5)
            .map(|i| {
                let z = match i {
                    0 => -0.0,
                    4 => 0.0,
                    _ => 1.0,
                };
                bx(-10.0 + 2.0 * i as f64, -2.0 - 2.0 * i as f64, z, 1.0, 1.0)
            })
            .collect();
        let mut old = left.clone();
        old.extend((0..5).map(|i| bx(1.0 + 2.0 * i as f64, 1.0, 1.0, 1.0, 1.0)));
        let mut now = left.clone();
        now.extend((0..5).map(|i| bx(1.0, 1.0 + 8.0 * i as f64, 1.0, 1.0, 1.0)));
        let map: Vec<u32> = (0..10).map(|i| if i < 5 { i } else { NONE }).collect();
        let (tree, orders) = Bvh::build_keeping(old.clone());
        let (got, _, _) = Bvh::rebuild(now.clone(), &tree, &orders, &map);
        let want = Bvh::build_reference(&now);
        assert_eq!(format!("{got:?}"), format!("{want:?}"));
        // Random boxes with odd values, a few edits each.
        let mut r = Mix(1_080_002);
        let odd = |r: &mut Mix| -> f64 {
            match r.below(10) {
                0 => f64::NAN,
                1 => f64::INFINITY,
                2 => f64::NEG_INFINITY,
                3 => -0.0,
                4 => 0.0,
                _ => (r.below(5) as f64 - 2.0) * 0.5,
            }
        };
        for case in 0..300 {
            let n = 5 + r.below(120) as usize;
            let mut boxes: Vec<Aabb> = Vec::with_capacity(n);
            for _ in 0..n {
                if !boxes.is_empty() && r.below(4) == 0 {
                    let k = r.below(boxes.len() as u64) as usize;
                    boxes.push(boxes[k]);
                } else {
                    let p = DVec3::new(odd(&mut r), odd(&mut r), odd(&mut r));
                    let q = DVec3::new(odd(&mut r), odd(&mut r), odd(&mut r));
                    boxes.push(Aabb::of(&[p, q]));
                }
            }
            assert_eq!(
                format!("{:?}", Bvh::build(&boxes)),
                format!("{:?}", Bvh::build_reference(&boxes)),
                "case {case}"
            );
            let (tree, orders) = Bvh::build_keeping(boxes.clone());
            let mut now = Vec::new();
            let mut map = vec![NONE; n];
            for (k, b) in boxes.iter().enumerate() {
                match r.below(8) {
                    0 => {}
                    1 => {
                        let p = DVec3::new(odd(&mut r), odd(&mut r), odd(&mut r));
                        now.push(Aabb::of(&[p, p]));
                    }
                    _ => {
                        map[k] = now.len() as u32;
                        now.push(*b);
                    }
                }
            }
            let (got, _, _) = Bvh::rebuild(now.clone(), &tree, &orders, &map);
            assert_eq!(
                format!("{got:?}"),
                format!("{:?}", Bvh::build_reference(&now)),
                "case {case}"
            );
        }
    }

    /// Lane 114: the radix sort puts items in exactly the reference's order (centre by
    /// `f64::total_cmp`, ties by index) along every axis, for centres that tie, signed
    /// zeros, infinities, NaN of either sign and with payloads, subnormals and the largest
    /// numbers, all of the items or any subset of them (in index order, as the builds give
    /// them), keys that differ in one byte only or in all eight, and all keys the same.
    #[test]
    fn the_keyed_sort_gives_the_reference_order() {
        let odd = [
            0.0,
            -0.0,
            f64::INFINITY,
            f64::NEG_INFINITY,
            f64::NAN,
            -f64::NAN,
            f64::from_bits(0x7ff0_0000_0000_0001),
            f64::from_bits(0xfff0_0000_dead_beef),
            f64::MIN_POSITIVE,
            -f64::MIN_POSITIVE,
            f64::from_bits(1),
            f64::from_bits(0x8000_0000_0000_0001),
            f64::MAX,
            f64::MIN,
            1.0,
            -1.0,
            0.5,
        ];
        let mut r = Mix(1_140_156);
        let mut cases = 0;
        for case in 0..400 {
            let n = [0usize, 1, 2, 3, 7, 40, 300, 2000][case % 8];
            let kind = case / 8 % 4;
            // Keys that differ in byte `byte` alone: 0.75 with that byte of its bits set
            // at random (an exact centre: the box is that one point).
            let byte = case / 32 % 8;
            let boxes: Vec<Aabb> = (0..n)
                .map(|_| {
                    let mut v = || match kind {
                        0 => match r.below(3) {
                            0 => odd[r.below(odd.len() as u64) as usize],
                            1 => r.coord(),
                            _ => (r.below(7) as f64 - 3.0) * 0.5,
                        },
                        1 => (r.below(7) as f64 - 3.0) * 0.5,
                        2 => f64::from_bits(0.75f64.to_bits() ^ (r.below(256) << (8 * byte))),
                        _ => 1.25,
                    };
                    if kind == 2 {
                        let p = DVec3::new(v(), v(), v());
                        return Aabb { min: p, max: p };
                    }
                    // Built field by field: `Aabb::of` would drop a NaN corner.
                    Aabb {
                        min: DVec3::new(v(), v(), v()),
                        max: DVec3::new(v(), v(), v()),
                    }
                })
                .collect();
            // All the items, or some, in index order (as the builds give them).
            let items: Vec<u32> = (0..n as u32)
                .filter(|_| r.below(4) != 0 || case % 2 == 0)
                .collect();
            for axis in 0..3 {
                let mut fast = items.clone();
                let mut slow = items.clone();
                sort_along(&boxes, &mut fast, axis);
                sort_along_reference(&boxes, &mut slow, axis);
                assert_eq!(fast, slow, "case {case}, axis {axis}");
                cases += 1;
            }
        }
        assert_eq!(cases, 1200);
        // The key's order is `total_cmp`'s for every pair of the odd values.
        for &a in &odd {
            for &b in &odd {
                assert_eq!(
                    total_order_key(a).cmp(&total_order_key(b)),
                    a.total_cmp(&b),
                    "{a:?} {b:?}"
                );
            }
        }
    }

    /// Lane 114: a tree holds exactly the bytes [`Bvh::bytes_for`] weighs it at (the weight
    /// a scene cache holds against its limit): its node list is made with room for exactly
    /// the tree's nodes and never grows. Built, built keeping its orders, and rebuilt copying from
    /// an old tree.
    #[test]
    fn a_tree_holds_the_bytes_it_is_weighed_at() {
        let mut r = Mix(114);
        for n in (0..=70).chain([127, 128, 129, 1000, 4097]) {
            let boxes = random_boxes(&mut r, n);
            let b = Bvh::build(&boxes);
            assert_eq!(b.nodes.len(), Bvh::nodes_for(n), "{n}");
            assert_eq!(b.heap_bytes(), Bvh::bytes_for(n), "{n} boxes built");
            let (k, orders) = Bvh::build_keeping(boxes.clone());
            assert_eq!(k.heap_bytes(), Bvh::bytes_for(n), "{n} boxes, orders kept");
            // A rebuild with the last box dropped and two new ones: most of it copied.
            let mut now = boxes.clone();
            let mut map: Vec<u32> = (0..n as u32).collect();
            if n > 0 {
                now.pop();
                map[n - 1] = NONE;
            }
            now.extend(random_boxes(&mut r, 2));
            let (got, _, _) = Bvh::rebuild(now.clone(), &k, &orders, &map);
            assert_eq!(got, Bvh::build_reference(&now), "{n}");
            assert_eq!(got.heap_bytes(), Bvh::bytes_for(now.len()), "{n} rebuilt");
        }
    }

    /// Lane 108, pass 3: the node count without a memo is the memo's, for every n up to
    /// 20,000 and a spread of large n (powers of two and their neighbours, odd and even,
    /// up to 200 million); and a weight past `usize::MAX` is `usize::MAX`.
    #[test]
    fn the_node_count_needs_no_memo_and_never_wraps() {
        for n in 0..=20_000 {
            assert_eq!(Bvh::nodes_for(n), Bvh::nodes_for_memo(n), "n = {n}");
        }
        let mut large: Vec<usize> = Vec::new();
        for p in 15..=27 {
            let b = 1usize << p;
            large.extend([b - 3, b - 1, b, b + 1, b + 5]);
        }
        large.extend([
            99_999,
            100_000,
            1_080_000,
            3_333_333,
            12_345_677,
            87_654_321,
            199_999_999,
            200_000_000,
        ]);
        for n in large {
            assert_eq!(Bvh::nodes_for(n), Bvh::nodes_for_memo(n), "n = {n}");
        }
        assert_eq!(Bvh::bytes_for(usize::MAX), usize::MAX);
        assert_eq!(Bvh::bytes_for(usize::MAX / 8), usize::MAX);
        // Just past where the items alone overflow (the nodes' share is below it).
        let per_item = std::mem::size_of::<u32>() + std::mem::size_of::<Aabb>();
        assert_eq!(Bvh::bytes_for(usize::MAX / per_item + 1), usize::MAX);
        assert!(Bvh::nodes_for(usize::MAX) > 0);
    }
}
