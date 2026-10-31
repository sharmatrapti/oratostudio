# media_import

Import an image, video, audio file, font or character into the project: a file is copied to media/<id>.<ext>, probed with ffprobe for size, duration, alpha and sound, and added to the project's assets so elements can use it by id. A character folder (info.json with the action map, the alpha WebM, a tint mask if any) is copied whole to media/<id>/ and becomes a character2d asset that character_add can place. A relative path is looked up in the project folder first, then the server's working directory.

Vocabulary: path (a file, or a character folder) or url; id (default from the file name, or the character's name); kinds image, video, audio, font and character2d are detected from the file.

Examples:
- User says: use music.wav from my incoming folder as the music -> media_import {"path": "incoming/music.wav", "id": "music"}
- User says: add this badge image -> media_import {"path": "incoming/badge.png"}
- User says: bring in the character I exported to incoming/robot -> media_import {"path": "incoming/robot", "id": "robot"}
