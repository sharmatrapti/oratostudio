# Milestone 1 acceptance: manual run in Claude Code

The scripted half of the acceptance runs as `fixtures/e2e/ten-edits.e2e.test.ts` and
`fixtures/e2e/m0.e2e.test.ts` (`pnpm test:e2e`). This is the other half: the same ten prompts
typed into Claude Code, so a model picks the tool calls from the descriptions alone. The
transcript is saved here as `transcript.md`.

## Set up

Run everything from the repo root. `.mcp.json` there is what registers the server, so `claude`
started in another folder does not see it.

```
cd <repo root>
pnpm install && pnpm build
node scripts/acceptance-m1.mjs      # copies the start project to fixtures/out/acceptance-m1
claude                              # in the repo root; approve the oratostudio MCP server
```

## Prompts, one at a time

0. Open the project at fixtures/out/acceptance-m1 and show me the frame at 1 second.
1. Make the title bigger.
2. Put the logo in the top right corner.
3. Move the subtitle under the title with a small gap.
4. Make the title come in word by word from the top.
5. Start the subtitle half a second after the title.
6. Change the background to dark navy.
7. Make the logo smaller.
8. Use the brand colour for the title.
9. Add a lower-third with my name.
10. Make the whole video 9:16.
11. Undo the last change.
12. Redo it, check the layout, show me a contact sheet and render a draft.

## What to check

- Prompts 1 to 10 each take one edit tool call, and none of those calls has a pixel number in it.
- After each edit, `layout_report` (Claude may call it, or the edit result's issues) shows zero issues.
- The previews in prompts 0 and 12 appear as images in the chat.
- Undo puts back the 16:9 scene. The draft render lands under `renders/`.

## Save the transcript

Export the session (`/export`, or copy the chat) to `docs/acceptance/m1/transcript.md`. Put a
line under each prompt saying which tool was called and whether the check above held.
