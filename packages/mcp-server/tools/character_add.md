# character_add

Put a character in a scene with a list of actions, in a character slot. The character is a project asset (imported with media_import from a folder with info.json and an alpha WebM) or a name from the assets://characters catalogue, which is added to the project on first use. Each action plays its intro once, loops to fill, and exits only when the next action differs; a name alone plays one pass, a duration in seconds snaps to whole loops so every cut lands on a loop boundary, and the last action fills the element, unless it has finish: true, which plays it to its end (sit, then stand up again) with the resting action after it. The result gives the resolved box, the placed actions with their times, and any layout issues.

Vocabulary: asset (a project character or a catalogue name); slot character-left (default) or character-right (any of {{slots}} is accepted); actions as names or {name, duration, finish}; mirror (a character made for one side is mirrored automatically in the other slot; mirror flips that); tint ({{colors}} or hex, default brand; applies only to a character with a tint mask); lipsync (the id of the audio element holding its voice: the mouth moves while the voice is heard and is still in the pauses); timeline {start, duration} in seconds or words ("after t1", "with vo1", "until end"), default start 0 and duration "until end". While a character is speaking, use only talk, wave, point, present or shrug: never idle or another action during its own dialogue.

Examples:
- User says: add Nikki on the left, waving then talking -> character_add {"asset": "nikki", "actions": ["wave", "talk"]}
- User says: in the outro, put the character on the right waving for 3 seconds then idle, jacket in coral -> character_add {"scene": "s2", "asset": "synth", "slot": "character-right", "actions": [{"name": "wave", "duration": 3}, "idle"], "tint": "coral"}
- User says: she sits down, waits, and stands up again -> character_add {"asset": "nikki", "actions": [{"name": "sit", "finish": true}]}
- User says: Nikki pointing at the title from 1 second -> character_add {"asset": "nikki", "actions": ["point"], "timeline": {"start": 1}}
