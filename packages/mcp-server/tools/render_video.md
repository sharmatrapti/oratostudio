# render_video

Render the open project to a video file under renders/. Draft is the quick check (480p, 2 Mbit, audio not normalised); final is the deliverable at the project size, with audio loudness-normalised to -23 LUFS. Returns the file path, the rung used, timings, an audio summary and any warnings.

Vocabulary: quality draft or final (default draft); rung 1, 2 or 3 forces an encode path (debugging only).

Examples:
- User says: render a quick draft -> render_video {"quality": "draft"}
- User says: render the final video -> render_video {"quality": "final"}
