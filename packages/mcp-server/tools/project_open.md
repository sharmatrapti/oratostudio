# project_open

Open a project folder, or create one there. The server keeps one project open at a time and every other tool works on it. Paths are absolute or relative to the server's working directory.

Vocabulary: create takes name, aspect ({{aspects}}), width, height, fps, background (a colour word or hex), transparent, and duration (seconds of the first scene, default 5). Creating where a scene.json already exists just opens it.

Examples:
- User says: start a new video called Launch -> project_open {"path": "videos/launch", "create": {"name": "Launch"}}
- User says: make a vertical one for Shorts -> project_open {"path": "videos/short", "create": {"name": "Short", "aspect": "9:16", "duration": 8}}
- User says: open the launch video again -> project_open {"path": "videos/launch"}
