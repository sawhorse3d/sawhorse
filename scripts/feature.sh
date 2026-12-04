#!/usr/bin/env bash
# One worktree per feature (AGENTS.md).   npm run feature -- new <short-name> | done <short-name> | list
set -euo pipefail
root="$(git worktree list --porcelain | sed -n '1s/^worktree //p')"
what="${1:-list}" name="${2:-}"
dir="$root/.claude/worktrees/$name" branch="feature/$name"
git -C "$root" fetch -q --prune origin 2>/dev/null || echo "offline: using what is here"
base="$(git -C "$root" rev-parse -q --verify --abbrev-ref origin/dev 2>/dev/null || echo dev)"
named() { [[ "$name" =~ ^[a-z0-9]+(-[a-z0-9]+)*$ ]] || { echo "a short name: lower case, digits and dashes"; exit 1; }; }
case "$what" in
  new)
    named
    git -C "$root" config core.hooksPath .githooks
    git -C "$root" worktree add --no-track "$dir" -b "$branch" "$base"
    ln -s "$root/node_modules" "$dir/node_modules"
    [ -d "$root/src/wasm/pkg" ] && mkdir -p "$dir/src/wasm" && cp -R "$root/src/wasm/pkg" "$dir/src/wasm/pkg"
    cp "$dir/.github/pull_request_template.md" "$dir/PR.md"
    echo "$dir on $branch, from $base" ;;
  done)
    named
    [ -z "$(git -C "$dir" status --porcelain)" ] || { echo "$dir has uncommitted work: not removed"; exit 1; }
    git -C "$root" merge-base --is-ancestor "$branch" "$base" || { echo "$branch is not in $base yet: not removed"; exit 1; }
    # Only what `new` put there and git ignores: the link, the kernel's build, PR.md.
    git -C "$root" worktree remove --force "$dir"
    git -C "$root" branch -D "$branch"
    echo "$name is merged and gone" ;;
  list)
    git -C "$root" worktree list
    echo "not in $base yet:"
    git -C "$root" branch --no-merged "$base" --format='  %(refname:short)' ;;
  *) echo "new <short-name> | done <short-name> | list"; exit 1 ;;
esac
