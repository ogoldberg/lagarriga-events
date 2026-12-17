# Reviewing changes to Agenda La Garriga

Use Loopkit for independent review. This workflow covers changes to the site, ingester, tests and research. A review of the software does not approve any proposed calendar event.

## Prepare a branch

- Choose a single change and state the actual base branch. For stacked work, identify the parent PR and review only the difference from that parent. Keep narrative work on its integration stack until the owner authorises release.
- For a bug, demonstrate the failure on the old behaviour. Keep the example as a regression test. Use synthetic submissions and local feed examples. Leave the shared history fixtures intact.
- Run `npm test` before every push. Put the result and count in the PR body along with the behaviour changed, the tests that demonstrate it, any open questions and any required review-focus cases. Keep credentials, private submissions and personal data out of the evidence.

## Get an independent review

1. Use Loopkit’s `/review-pr <number>` with a fresh reviewer from a different model family to the implementer. For example, Claude can review a Codex change. Gemini through Antigravity can also review it. The reviewer checks the base, commit, full diff, affected callers and tests in a separate checkout.
2. To review before opening the PR, run `/review-pr --pre-pr` on the committed branch. The runner-neutral equivalent for a Codex change with Gemini is shown below. Run it in an isolated checkout of the branch where the remote default points to the intended base. Check that the generated prompt names the right base before relying on its result.
3. Record the reviewer, full commit SHA, verdict, tests run and any limits. An unavailable reviewer, timeout, dry run or inconclusive review leaves the check open. A different independent runner can take over. Keep Loopkit’s generated markers local.
4. For each finding, record the affected behaviour and evidence, then the fix and test, the reason for rejecting it, or a specific follow-up with the remaining risk. Resolve blockers before merge. Re-run review after any commit changes the head, including a conflict resolution.
5. On opening a PR after pre-review, verify the remote head matches the reviewed SHA. Promote only a successful, non-dry-run marker for that same commit. Check the GitHub review summaries, inline findings and conversation comments as well. A pre-review cannot include later bot or human findings.

The shell examples assume `LOOPKIT_ROOT` points to a local checkout of the workflow kit. Substitute the actual number for `PR_NUMBER` after opening the PR.

```sh
LOOPKIT_PR_IMPLEMENTER=codex bash "$LOOPKIT_ROOT/plugin/scripts/loopkit-review-pr" \
  --pre-pr --repo ogoldberg/lagarriga-events --runner agy

git rev-parse HEAD
gh pr view "$PR_NUMBER" --repo ogoldberg/lagarriga-events --json baseRefName,headRefOid
# After checking the verdict, base and matching commit
bash "$LOOPKIT_ROOT/plugin/scripts/promote-pre-pr-marker.sh" "$PR_NUMBER"
```

If you use an independent clone, the promoted marker stays in that clone. After verifying the PR number and commit, transfer the generated `.claude/markers/pr-<number>.marker` to the same location in the checkout used for merge. Preserve existing markers and resolve mismatches by reviewing the current head again.

## History and release

- A separate reader checks new facts against the original sources. Distinguish the date covered by the evidence from the publication date. Separate budget forecasts, sales, costs and financial results. Identify exceptional periods such as pandemic closures.
- For narrative changes, perform a two-way claim check. Check the rendered text against the facts listed in each note, then confirm each listed fact is actually stated. Check uncited text separately. Rebuild the preview and refresh affected reports after changes. Record missing evidence and unresolved translations.
- The owner approves English voice and coverage before translation. Check Catalan and Spanish against the approved text. Review approval does not grant permission to merge or deploy. Production deployment is a separate manual Vercel CLI action from the owner’s machine and requires explicit approval each time. Pushing to main does not deploy.
