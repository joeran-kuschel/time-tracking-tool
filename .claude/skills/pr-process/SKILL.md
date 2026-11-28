---
name: pr-process
description: The pull request process of the time tracking tool, from a finished and approved feature to the merge. Use when a feature, fix or refactoring is approved in the browser review and ready for a pull request, when the user asks to open, push or merge a pull request, or asks what comes next after the review. Never push, open or merge on your own: each of those needs the user's word.
---

# Pull request process

Every code change (fix, new feature, refactoring) goes into its own branch and reaches `main` through a pull request; docs and rules changes too. `main` is protected by the ruleset "Protect main" (pull request required, checks `backend tests` and `frontend tests` must pass, no force push, no deletion; `documentation/backend/repository.md`). Never push to `main` directly, not even though the admin bypass would allow it.

## Before the process: the browser review

Every new feature is shown in the browser first: check out the branch, start the dev server (`frontend-dev` in `.claude/launch.json`, a local file that is not in git; the entry starts Vite from `frontend/` on port 5173, add it if the file is missing) with `preview_start`, and let the user look at it (setup with a throwaway database: `documentation/backend/browser-review.md`). Change requests from that review are done on the branch first; the process below starts only after the user approves. Clean up the review setup afterwards (servers, throwaway database, the file with the test password, any temporary `launch.json` entry).

## The steps

1. Run the `test-engineer` agent (`.claude/agents/test-engineer.md`) on everything the pull request brings in. It writes the missing tests and reports coverage gaps and bugs. Fix every bug it finds on the branch before step 2; a known bug never goes into a pull request. Also use it after implementing a feature or fix outside this process.
2. Run the `code-reviewer` agent (`.claude/agents/code-reviewer.md`) one time, on everything the pull request brings in, including the tests the `test-engineer` added and the bug fixes. Fix its findings or discuss them (a refactoring it suggests needs the user's permission).
3. Run `npm run extract` in `frontend/` and `backend/` and commit the catalogs, so the final test run sees the tree that goes into the pull request.
4. Run the entire test suite (backend and frontend) as the last step. If it fails, fix the cause and run it again. Neither agent runs again on fixes of its findings or of a failed run. Show the test-engineer's report and the full-suite timings in the chat.
5. When the user asks for the pull request (pushing needs their word), push the branch and open it with `gh pr create`: fill in `.github/pull_request_template.md`, end the description with the attribution line, and name the GitHub issue it implements with `Closes #<number>`, so GitHub closes it on merge.
6. Wait until `backend tests` and `frontend tests` are green on GitHub; a red check is fixed on the branch with a new commit, and the entire suite runs again first before that push.
7. Merge it (`gh pr merge --merge`, so history keeps its merge commits) only when the user says so, which also holds for Dependabot pull requests. Never enable auto-merge unless asked.
8. GitHub deletes the branch. Update the local `main` (`git checkout main && git pull`) and delete the local branch. If the pull request closed an issue, check that it is closed and comment with the merge commit, e.g. `gh issue comment <number> --body "Implemented in https://github.com/joeran-kuschel/time-tracking-tool/commit/<sha>"`.

Dependabot pull requests follow the same steps: fetch the branch and fix it first when its checks fail.

## Afterwards

Deploying the merged change to the cluster is a separate step, only when asked: the `/deploy` skill. A change with a migration needs it applied to the cluster by hand first.
