---
title: "cGit — A Terminal Git Client in Rust That Draws Its Own Commit Graph"
description: "A tour of cGit, a Ratatui-based terminal Git client: a commit graph computed from scratch, a port of VS Code's diff algorithm, conflict-safe staging, a GitHub tab built on gh, and a self-updating release pipeline."
date: 2027-01-02
category: engineering
tags: ["rust", "ratatui", "git", "tui", "terminal", "developer-tools", "open-source", "cli"]
project: "cgit"
---


## Table of Contents

1. [What cGit Is](#1-what-cgit-is)
2. [Why I Built cGit](#2-why-i-built-cgit)
3. [The Tabs](#3-the-tabs)
4. [Driving the git CLI](#4-driving-the-git-cli)
5. [The Commit Graph Is Computed, Not Scraped](#5-the-commit-graph-is-computed-not-scraped)
6. [VS Code's Diff, Ported](#6-vs-codes-diff-ported)
7. [Keeping the UI Fast](#7-keeping-the-ui-fast)
8. [Staging Without Footguns](#8-staging-without-footguns)
9. [The GitHub Tab Goes Through gh](#9-the-github-tab-goes-through-gh)
10. [Releases and Self-Update](#10-releases-and-self-update)
11. [By the Numbers](#11-by-the-numbers)
12. [What Is Not There Yet, and Takeaways](#12-what-is-not-there-yet-and-takeaways)

---

## 1. What cGit Is

**cGit** is a terminal Git client in the spirit of GitHub Desktop and Sourcetree, built with [Ratatui](https://ratatui.rs). Point it at a repository and you get a tree-style history, a fuzzy branch switcher, a diff viewer with hunk staging, stash management and an interactive conflict resolver — all from the keyboard, and all clickable with the mouse if you prefer. With the [GitHub CLI](https://cli.github.com) installed it also grows a GitHub tab: pull requests, issues and Actions runs.

```sh
cGit /path/to/any/repo     # or just: cGit   (current directory)
```

It needs `git` on your `PATH`, and nothing else. The GitHub tab additionally needs `gh` (logged in) and a repository with a GitHub remote; without them the tab simply is not there and nothing else changes. Press `?` inside the app for the key reference.

| How | Install | Update |
|---|---|---|
| **Release download** (Linux and Windows, x86_64) | unpack the archive from the [Releases](https://github.com/arklnd/cGit/releases) page anywhere on your `PATH` | `cGit --update` |
| **cargo** | `cargo binstall cGit` (downloads the release build) or `cargo install cGit` (compiles it) | run the same command again |

The current version is **0.0.7**, and the whole thing was written in a burst. The repository has 35 commits over four days of activity in December 2026:

| Day | Commits | What landed |
|---|---|---|
| 11 Dec | 16 | the first Ratatui skeleton at 01:09, then history, stashes, settings, full-file diffs, conflict-safe staging, a release pipeline, the commit graph, syntax highlighting and resizable panes |
| 16 Dec | 6 | a new diff style, more diff settings, the VS Code-like diff, version 0.0.5 |
| 17 Dec | 6 | the GitHub tab, the self-updater, the Actions graph, version 0.0.6 |
| 18 Dec | 7 | pre-releases on crates.io, Windows settings fix, "diff to editor", multi-hash search |

---

## 2. Why I Built cGit

I spend a lot of my time in a terminal with [opencode](https://opencode.ai) open, working with AI models. In that setup, even the basic git operations — see what changed, stage a few files, commit, switch a branch — meant typing the same git commands over and over. None of it is hard, it is just tedious, and I did not want to open an editor or a GUI client by hand every time I needed to do git. What I wanted was a git tool that lives in the terminal and that I can simply drive.

There are plenty of those. [lazygit](https://github.com/jesseduffield/lazygit) is the best known. But I found the UX of the ones I tried a bit non-intuitive, so I built one from scratch, with one goal: it should be obvious how to use it. So cGit is modelled on GitHub Desktop and Sourcetree rather than on the terminal-first tools. You switch tabs with the number keys, the mouse works everywhere, and the bottom line lists the keys that work in the pane you are in, with a full key reference one `?` away.

The rest of this post is about the parts I think are the most interesting to build, not a feature checklist. The README has that.

---

## 3. The Tabs

Everything lives in one of seven tabs, switched with `1`–`7`.

| Tab | What it does |
|---|---|
| **1 Changes** | Staged, unstaged and conflicted files with a live diff. Stage single hunks or everything, discard, stash, commit and amend, open the file in your editor at the selected hunk. Refreshes by itself when files change on disk. |
| **2 History** | The commit graph, commit details, per-file diffs, search by subject, author, ref or hash (one or several), checkout, branch, tag, cherry-pick, revert, reset. |
| **3 Branches** | Local, remote and tag lists with ahead/behind; switch, create, rename, delete, merge (ff / no-ff / squash), rebase. |
| **4 Stashes** | List, preview, apply, pop, drop, branch from a stash. |
| **5 Conflicts** | Resolve each hunk with *current / incoming / both / neither*, undo, save and stage; continue, abort or skip the running merge, rebase, cherry-pick or revert. Any operation that hits a conflict drops you here automatically. |
| **6 Settings** | Git identity per repository and globally, diff options, remotes, update channel. |
| **7 GitHub** | Pull requests, issues and Actions runs. Only shown when `gh` can work. |

A few details matter more than they look. Every list and diff has a scrollbar you can click and drag. The borders between panes can be dragged, and the sizes are remembered per tab as a *share* of the terminal, so they scale when the terminal is resized. Double-click a border and it goes back to its default.

---

## 4. Driving the git CLI

The first decision was the boring one: cGit does not use libgit2. Every operation is a `git` subprocess. That means hooks, config and credential helpers all behave exactly as they do in your shell, and there is no C library to build. The cost is that cGit has to be careful about *how* it calls git. This is the entire environment it sets up for every command:

```rust
c.arg("-C")
    .arg(&self.root)
    .args(["-c", "core.quotepath=off", "-c", "color.ui=never"]);
c.env("GIT_OPTIONAL_LOCKS", "0")
    .env("GIT_TERMINAL_PROMPT", "0")
    .env("GIT_EDITOR", "true")
    .env("GIT_SEQUENCE_EDITOR", "true")
    .env("GIT_MERGE_AUTOEDIT", "no")
    .env("GIT_PAGER", "cat")
    .env_remove("LC_ALL")
    .env_remove("LANGUAGE")
    .env("LC_MESSAGES", "C");
```

Each line exists because a TUI owns the terminal and git, left alone, assumes it does:

- **`GIT_TERMINAL_PROMPT=0`** and, for network commands, `ssh -o BatchMode=yes` (unless you configured your own): a credential prompt written to the tty would corrupt the screen. Use an ssh-agent or a credential helper.
- **`GIT_EDITOR=true`** for internal calls, so a merge, rebase or amend never opens an editor behind the UI. Your real `VISUAL` / `EDITOR` is only used when you press `e`.
- **`GIT_OPTIONAL_LOCKS=0`** tells git not to take the optional index locks a plain `git status` would, the setting git documents for background processes. cGit refreshes its status snapshot in the background and should not fight whatever else you are doing in another terminal.
- **`LC_MESSAGES=C`** so that recognising an error message such as "does not have any commits" does not depend on your locale.

Output is parsed from formats git promises to keep stable. Status comes from `git status --porcelain=v2 --branch -z`; history from `git log --topo-order` with a custom format whose fields are separated by the ASCII unit separator (`%x1f`), so no commit subject can confuse the parser.

---

## 5. The Commit Graph Is Computed, Not Scraped

The History tab is the one I wanted to get right. The obvious way to draw a graph is to run `git log --graph` and show what it prints, but that output is ASCII art: slashes and backslashes that lean, plus extra connector rows between commits. You can only map it character by character, and it never looks clean.

So cGit asks git for the commits in **topological order** (every commit before its parents) and lays out the lanes itself. The history of that code is short. The commit that introduced the graph, at 13:46 on 11 December, literally says *"Braille dots"* in its message. Twelve minutes later the renderer was rewritten around box-drawing characters (that commit touched four files and removed 505 lines while adding 377), and it has stayed that way.

### Lanes that wait for a commit

The model is in the header comment of `src/graph.rs`. Each open branch occupies a *lane* that waits for the commit it expects next. A commit sits in the lane waiting for it; its first parent continues in that lane; further parents either join a lane that already waits for them or open a new one. The result is purely geometric, and describes every row on its own:

```rust
pub struct GraphRow {
    /// Lane of the commit's node.
    pub lane: usize,
    pub color: usize,
    pub merge: bool,
    /// Other lanes running straight through this row.
    pub pass: Vec<LaneRef>,
    /// Lanes that end at this node by bending into it from above.
    pub merges_in: Vec<LaneRef>,
    /// Lines to further parents, leaving the node sideways and turning down.
    pub branches_out: Vec<Out>,
}
```

Because each row says which lanes run through it, which end in it and which new lines leave it, every bend is drawn inside the commit's own row. There are no connector rows between commits, so a row in the list is a commit.

### One table for every corner

Rendering is where the bit tricks are. Lanes sit two columns apart, and the column between two lanes carries the horizontal runs. Each cell records which of its four sides a line touches as a bit mask, and a single table turns the mask into a glyph:

```rust
const UP: u8 = 1;
const DOWN: u8 = 2;
const LEFT: u8 = 4;
const RIGHT: u8 = 8;

fn glyph(mask: u8) -> char {
    match mask {
        0 => ' ',
        m if m == UP | DOWN => '│',
        m if m == LEFT | RIGHT => '─',
        m if m == DOWN | RIGHT => '╭',
        m if m == DOWN | LEFT => '╮',
        m if m == UP | RIGHT => '╰',
        m if m == UP | LEFT => '╯',
        m if m == UP | DOWN | RIGHT => '├',
        m if m == UP | DOWN | LEFT => '┤',
        m if m == DOWN | LEFT | RIGHT => '┬',
        m if m == UP | LEFT | RIGHT => '┴',
        _ => '┼',
        // single stubs (╵ ╷ ╴ ╶) omitted
    }
}
```

Corners, T-junctions and crossings all come out of that one rule. Here is a real History screen, captured from the repository's own `dump_history_graph` test (`cargo test dump_history_graph -- --ignored --nocapture`), which builds a throw-away repository with two feature branches, a hotfix and three merges. In the app each lane has its own colour, and the commit and branch names are badges; a text dump shows the shape:

```text
◉      b90f4a2  ● main   ◆ v1.0  release …
○─╮    e09f09d Merge branch 'feature/sear…
│ ●    411d38c  feature/search  highlight…
│ ●    38229a6 debounce search
│ ●    f9b74c1 add search box
○─┼─╮  265a376 Merge branch 'hotfix'
│ │ ●  7ef0e06  hotfix  urgent hotfix
○─┼─┤  5b73602 Merge branch 'feature/logi…
│ │ ●  8b3b274  feature/login  add login …
● │ │  2ed47a8 fix typo on main
●─┴─╯  0d4f52f second on main
●      7d62af1 initial commit
```

`●` is a commit, `○` a merge and `◉` the HEAD. Three rows show the idea:

- `○─┼─╮` (the hotfix merge): the node is in lane 0, its second parent opens a new lane on the right, and the line crosses lane 1 on the way. The `┼` is the *pass-through* `UP | DOWN` of lane 1 meeting the horizontal run `LEFT | RIGHT`.
- `○─┼─┤` (the login merge): the `┤` in the last column is two things at once. The hotfix line arrives from above and the `feature/login` line leaves downward in the same lane, so the mask is `UP | DOWN | LEFT`. Nothing special-cases this; it falls out of OR-ing the two lines together.
- `●─┴─╯` (the common ancestor): both side lanes end at this row and bend into the node.

### Tested with random histories

A layout algorithm like this is easy to get subtly wrong, so the test does not rely on hand-picked examples. `every_parent_edge_is_connected_in_random_histories` builds 40 random histories of 150 to 249 commits from a tiny deterministic generator (a linear congruential one, so the test needs no extra crate). About one commit in six is a merge, and parents can be up to 15 commits away. For every parent edge it follows the line from the child to its parent: the lane must run through every row in between and end at, or bend into, the parent's node. It also checks that the number of side branches equals the number of parents minus one, and that no lane index falls outside the layout. The glyph table is covered by exact pictures.

The layout function is also generic: `layout_nodes` takes anything shaped like `(id, parents)` in an order where every node comes before its parents. Section 9 shows what that buys.

---

## 6. VS Code's Diff, Ported

The side-by-side diff is where cGit stops looking like a simple Git client. It has four independent switches: **align lines** (matching lines share a row even when a block was re-indented), **hatched gaps** where one side has no line, **word highlights** inside changed lines, and **`+` / `-` markers** beside the line numbers. All off is the classic look; all on is how VS Code shows a diff.

The interesting part is that this is not an imitation. `src/vsdiff.rs` is a function-by-function port of the algorithm VS Code's diff editor uses:

- the "advanced" lines diff (`defaultLinesDiffComputer`): a line diff, then a character diff of every changed stretch,
- the heuristics that turn character changes into whole words (a changed letter marks its word, short unchanged gaps between changes are bridged, changes slide to word boundaries),
- and the editor's `computeRangeAlignment`, the rule for which old line shares a row with which new line.

Words that only moved or were re-indented are not marked, exactly as in VS Code. The file header credits the original (MIT licensed, Microsoft) and says where it came from.

A port of a heuristic-heavy algorithm is only as good as its tests, so the tests don't check "looks right". `src/vsdiff_cases.rs` holds **235 text pairs** together with what the real implementation (the `monaco-editor` package, version 0.58.0) answered for each one: the changes, down to the column, and the rows of the side-by-side view. The tests require the Rust port to give the same answers. Here is the aligned layout for a small edit, taken from the `dump_settings_screens` test (word-level highlights are colour attributes, so a text dump cannot show them, but the alignment is visible: the changed lines are paired and the inserted `println!("bye")` has an empty slot on the left):

```text
┌ src/lib.rs (unstaged) +3 −2 ────────────────────────── w side-by-side · z folded ┐
│ @@ -1,7 +1,8 @@                                                                  │
│    1 fn add(a: i32, b: i32) -> i32 {    │   1 fn add(a: i64, b: i64) -> i64 {    │
│    2     a + b                          │   2     a.checked_add(b).unwrap()      │
│    3 }                                  │   3 }                                  │
│    4                                    │   4                                    │
│    5 fn main() {                        │   5 fn main() {                        │
│    6     println!("hi");                │   6     println!("hi");                │
│                                         │   7     println!("bye");               │
│    7 }                                  │   8 }                                  │
└──────────────────────────────────────────────────────────────────────────────────┘
```

Two smaller details in the same area:

- **Fold or show the whole file (`z`).** Folded shows each change with a few lines of context and a marker like `⋯ 18 unchanged lines hidden`. Whole-file mode asks git for the entire file with the changes marked. Git then returns one giant hunk, so cGit splits it back into change blocks using the same rules git uses (checked against git's own output in the tests), which keeps `n` / `N` navigation and hunk staging working.
- **Syntax colours come from real grammars.** `syntect` with the grammars and themes that `bat` ships, through the `two-face` crate, which is pure Rust with no C dependency. A diff only shows fragments of a file, so every hunk gets two fresh highlighters: one fed the old side (context and removed lines) and one fed the new side (context and added lines). A `/* ... */` that opens in a removed line therefore cannot colour the added lines. Highlighting runs on a background thread, is cancelled when you move on, is cached per diff, and stops after two seconds on huge diffs, leaving the rest plain.

And since a diff is often a reason to edit: pressing `e` in any diff opens the file of the selected hunk in `VISUAL` / `EDITOR` with the cursor on the hunk's first changed line. The line is passed the way each editor expects it: `+N` for vim and friends, `-g file:N` for VS Code, VSCodium and Cursor, `file:N` for Helix, Sublime Text and Zed.

---

## 7. Keeping the UI Fast

A terminal UI redraws on every key press, and a git client can trigger a lot of process spawns. The rule in cGit is simple: **the UI thread never waits for git**.

```mermaid
flowchart LR
    A["Key press or mouse event"] --> B["UI thread\nupdate selection, draw frame"]
    B -->|"selection rests for 70 ms"| C["Background job"]
    C -->|"spawns"| D["git"]
    D --> E["Result cache"]
    E -->|"next frame"| B
```

Concretely, in the History tab:

- The log row already carries the hash, author, date and subject, so that part of the detail pane is shown at once.
- The message body, file list and diff are fetched on a background thread, but only after the selection has **rested for 70 ms**. Holding `j` starts no git processes at all.
- Loaded commits are cached, so revisiting one is instant. Stale results are discarded. The next page of history is requested in the background.
- Only the rows on screen are built on each frame.

The README records the effect from the repository's own `perf_history` test: on a 3,000-commit test repository, holding `j` went from **9.4 ms to 3.0 ms per step**, and the rest is the redraw. It notes that on slower systems, where starting a process is expensive, the difference is larger.

Operations that change your files get different treatment. Switching branches, merging, rebasing, stashing and committing run on a worker thread together with the refresh that follows. The header shows a spinner, the current step (`Switching to 'feature/x'…`, then `Refreshing…`) and the elapsed time. After a quarter of a second a box explains why it is slow, and quick commands never flash it. Local operations pause input, because a checkout is changing your files and `q` should not abandon it, but `Ctrl+C` always works. Fetch, pull and push do not pause input at all: you can keep browsing while they run.

---

## 8. Staging Without Footguns

Several of the most useful things in cGit are the things it refuses to do.

**Stage all and unstage all act on an explicit list of files.** The shortcut would be `git add -A` and a plain `git reset`, and both are wrong in the middle of a merge: `git add -A` marks conflicted files as resolved *with the conflict markers still inside*, and `git reset` throws the merge state away. So cGit builds the list itself and leaves conflicted files alone, telling you why:

```rust
/// Stage every file with unstaged changes, including untracked ones. Conflicted files are
/// skipped: they must be resolved first, staging them would hide their conflict markers.
pub fn stage_all(app: &mut App) -> bool {
    let conflicts = app.status.conflict_count();
    let paths: Vec<String> = app
        .status
        .entries
        .iter()
        .filter(|e| e.has_unstaged())
        .map(|e| e.path.clone())
        .collect();
    // …
    match app.git.stage_paths(&paths) {
        // …
    }
}
```

Explicit paths also mean that a thousand files at once, file names with spaces, and repositories before their first commit all work, and the tests cover each of those.

**Hunk staging is disabled while *ignore whitespace* is on**, because a hunk produced with `-w` would not apply cleanly to the file.

**Git errors turn into choices.** Instead of showing a raw error, cGit recognises the common ones and offers the next step:

| What went wrong | What cGit offers |
|---|---|
| Switching branches with local changes in the way | stash and switch |
| Deleting an unmerged branch | force delete |
| Pull on diverged branches | merge, rebase or fast-forward only |
| Push rejected after a history rewrite | `--force-with-lease` |
| A commit hook fails | keeps your message for the next attempt |
| Commit fails because git does not know who you are | jumps to the identity settings and keeps the message |

Conflicts are handled the same way. Any operation that ends in a conflict takes you to the Conflicts tab automatically, where each hunk is resolved with one key, and a whole side can be taken at once.

---

## 9. The GitHub Tab Goes Through gh

cGit does not read your GitHub token and does not talk to the GitHub API. It runs `gh` with `--json` and parses the answer with `serde_json`, so your login, host, proxy and enterprise settings apply unchanged. Commands run in the work tree with `-R OWNER/REPO` pinned, so a repository with several remotes never makes `gh` ask which one you mean. The environment is locked down the same way as for git: `GH_PROMPT_DISABLED=1`, `NO_COLOR=1`, `GH_PAGER=cat` and `GH_EDITOR=true`, so nothing can draw over the screen or open an editor. `CGIT_GH` points cGit at a different program if you need one.

GitHub data is kept apart from git data. The git snapshot is polled every two seconds, but every GitHub call is a network round trip against a rate limit, so lists are cached for a minute (five seconds while a run is in progress), details load a moment after the selection settles, and answers to questions that are no longer relevant are dropped. Everything happens on background threads, and a failing network never takes the tab away: the lists say so, and `r` retries.

What you can do from the tab:

- **Pull requests:** list with checks and review state, an overview with description, comments, reviews and files, the diff in cGit's own diff viewer, check out, create one (the branch is pushed first), merge with the method you pick, approve or request changes, edit, close, reopen, draft and ready, update branch.
- **Issues:** list, description and comments; new, comment, close, reopen, edit, and create-and-check-out a branch for the issue.
- **Actions:** workflow runs, the log of what failed, re-run, re-run failed jobs, cancel, start a workflow.

### The workflow graph is the History graph

The part I enjoyed most is the Actions view. A run's jobs and steps are drawn as a **graph**: a lane per job, a dot per step with how long it took, forks and joins where jobs wait for one another. It is drawn by the same code as the commit history (`layout_nodes` from section 5), with steps as nodes and a step's "parent" being whatever comes after it, so time runs from top to bottom.

There is one honest wrinkle. GitHub's API does not say which job `needs` which. So the hand-overs are worked out from the clock: a job that started after another one finished is taken to follow it. That is right for the usual `needs:` chains and fan-outs, and can only be wrong when a job waited for a free runner, which is why the view says the links are worked out and not known. When a wide matrix runs more jobs in parallel than the pane has room for lanes, the hand-overs around the widest ones are left out, and the view says that too.

---

## 10. Releases and Self-Update

cGit ships as release archives for Linux and Windows, and a release workflow decides what each push to `master` becomes:

```mermaid
flowchart LR
    P["push to master"] --> V{"version in Cargo.toml changed?"}
    V -->|"yes"| R["full release, for example v0.0.7"]
    V -->|"no"| Q["pre-release of the next version, for example v0.0.8-pre.24"]
```

Bumping `version` in `Cargo.toml` makes a full release; every other push is a pre-release, and the workflow runs `cargo test --release` on Linux before it builds.

### A versioning mistake worth recording

Pre-releases are named after the **next** version: after `0.0.6`, the next push is `0.0.7-pre.N`, where `N` is the workflow's run number. The reason is semver ordering:

```text
0.0.6  <  0.0.7-pre.20  <  0.0.7
```

An earlier scheme called them `0.0.6-pre.N`, which semver sorts *below* `0.0.6`, so newer code looked older than the release it followed, and anything that compares versions would have called `0.0.6` an update. (The old `v0.0.6-pre.19` tag is still in the repository as a fossil, and the updater orders the pre-release channel by publish date so it copes.) The same ordering is why pre-releases published to crates.io are safe: `cargo install cGit` stays on the last full release, and a pre-release has to be requested by its exact version.

### `cGit --update`

The updater is the one thing cGit does over the network by itself, and it is built to be hard to get wrong:

```sh
cGit --check-update                    # is there a newer version? changes nothing
cGit --update                          # replace this copy with the newest release
cGit --update --channel pre-release    # also consider the builds made for every push
```

- It checks the download against the release's `SHA256SUMS.txt`.
- It starts the new program once with `--version` and requires it to name the expected version, and only then replaces the old one. If anything fails, the old copy is left as it was.
- On Unix the replacement is an atomic rename, and a running copy keeps its old inode. Windows cannot overwrite a running executable, so the `self-replace` crate moves it aside and removes it when it exits.
- It refuses to replace a copy that cargo, Homebrew, npm, Scoop, WinGet or a system package manager put there, and tells you what to run instead.
- A background check runs at most once a day and only shows a `↑ 0.0.7` marker in the header. Nothing is downloaded until you ask. It can be switched off in the settings or with `CGIT_NO_UPDATE_CHECK=1`, and it is skipped when `CI` is set.

All the check sends is an ordinary HTTPS request for the list of releases of `arklnd/cGit`. TLS is `rustls` with bundled root certificates and the `ring` provider, so there is no OpenSSL to find at run time, and the updater sits behind a `self-update` cargo feature. A build with `--no-default-features` contains no network code at all, which is what a package maintainer who does the updating would want.

---

## 11. By the Numbers

| | |
|---|---|
| Rust source under `src/` | about 37,700 lines, of which about 1,900 are the recorded VS Code cases |
| Tests | 503 `#[test]` functions: unit tests plus end-to-end flows against throw-away repositories (real merges, stashes, bare remotes, hooks), no network needed |
| Commits | 35, across four days of activity (11, 16, 17 and 18 December 2026) |
| Tags | 22, of which 6 are full releases |
| Targets | Linux and Windows, x86_64; installable by release archive, `cargo binstall` or `cargo install` |
| Licence | MIT or Apache-2.0, at your option |

The dependency list is short for a program with this many features: `ratatui` for the UI, `syntect` with `two-face` for syntax colours, `serde` and `serde_json` for `gh`'s output, `semver` and `anyhow`, and `unicode-width` for the column arithmetic that a terminal UI lives and dies by. The updater adds `ureq`, `rustls`, `sha2`, `flate2`, `tar`, `zip` and (on Windows only) `self-replace`.

---

## 12. What Is Not There Yet, and Takeaways

cGit is at version 0.0.x and says so. Not included yet: interactive rebase editing, line-level staging, blame and file history, and submodule and worktree management. On the GitHub side: inline review comments on single diff lines, releases, labels, and workflow management beyond starting a run.

What I would take away from building it:

- **Use git itself as the API, and be strict about the environment.** Prompts, editors, pagers, locks and locale are what break a program that wraps git, not the commands.
- **Compute, don't scrape.** The commit graph became simple once it stopped being text to decode and became geometry to lay out. A single bit-mask table replaced a pile of special cases, and random-input tests replaced hand-picked ones.
- **When you port behaviour, record the original's answers.** Two hundred and thirty-five recorded cases from the real implementation turned "looks like VS Code" into something a test can fail.
- **Reuse engines across features.** The code that draws commits also draws CI runs, because both are "nodes with parents" in an order where children come first.
- **Make slowness visible and make input cheap.** Debounce before you spawn processes, show what the program is doing when it cannot be quick, and keep the risky operations from being cancelled halfway.

The source is on GitHub at [arklnd/cGit](https://github.com/arklnd/cGit). To try it:

```sh
cargo binstall cGit     # or: cargo install cGit
cd some/repo && cGit
```
