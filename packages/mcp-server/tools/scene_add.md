# scene_add

Add a scene (a section of the video with its own elements). It goes at the end unless after names a scene. Its start is the previous scene's end minus the incoming transition.

Vocabulary: duration in seconds or "auto" (ends with its last timed element; default 5); transitionIn {name, duration} with names {{transitions}}; background as a colour word or hex.

Examples:
- User says: add a 4 second outro after the first scene with a crossfade -> scene_add {"name": "Outro", "duration": 4, "after": "s1", "transitionIn": {"name": "crossfade", "duration": 0.6}}
- User says: add a scene on the brand colour -> scene_add {"background": "brand"}
