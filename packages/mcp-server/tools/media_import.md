# media_import

Import an image, video, audio file or font into the project: copied to media/<id>.<ext>, probed with ffprobe for size, duration, alpha and sound, and added to the project's assets so elements can use it by id. A relative path is looked up in the project folder first, then the server's working directory.

Vocabulary: path or url; id (default from the file name); kinds image, video, audio, font are detected from the file.

Examples:
- User says: use music.wav from my incoming folder as the music -> media_import {"path": "incoming/music.wav", "id": "music"}
- User says: add this badge image -> media_import {"path": "incoming/badge.png"}
