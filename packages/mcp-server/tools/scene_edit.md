# scene_edit

Change one scene by id: its name, duration, background or incoming transition; move it with move {after: sceneId or "start"}; or delete it with remove: true. A field set to null is cleared.

Vocabulary: transitions {{transitions}}; durations in seconds or "auto"; colours as words or hex.

Examples:
- User says: make the first scene 9 seconds -> scene_edit {"id": "s1", "duration": 9}
- User says: crossfade into the outro -> scene_edit {"id": "s2", "transitionIn": {"name": "crossfade", "duration": 0.5}}
- User says: put the outro first -> scene_edit {"id": "s2", "move": {"after": "start"}}
- User says: drop the outro -> scene_edit {"id": "s2", "remove": true}
