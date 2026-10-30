# history

List the project's edit history, or undo and redo edits. Every edit tool saves a full snapshot; undo and redo restore those snapshots exactly. A new edit after an undo discards the steps that were undone.

Vocabulary: action list, undo or redo; steps (default 1).

Examples:
- User says: undo the last change -> history {"action": "undo"}
- User says: redo it -> history {"action": "redo"}
- User says: what have we changed so far? -> history {"action": "list"}
