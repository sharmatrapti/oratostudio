# voice_generate

Turn a line of script into spoken audio: a WAV in the project's media folder and an audio asset with its duration. Then place it with element_add {"type": "audio"} and time other elements to it ("with vo1", "match vo1"). Make one voice per scene. The same text, voice and speed reuses the file already made. The text is sent to the provider's online service.

Vocabulary: voice (a name from assets://voices); speed 0.5 to 2, 1 is normal; provider (default edge-tts, for drafts only: its publishing rights are not settled); id (default vo1, vo2, ...).

Examples:
- User says: have Ava say hi, I'm Nikki -> voice_generate {"text": "Hi, I'm Nikki.", "voice": "ava"}
- User says: read the intro in an Indian English voice, a little slower -> voice_generate {"text": "This video was made without an editor.", "voice": "neerja-expressive", "speed": 0.9, "id": "intro"}
