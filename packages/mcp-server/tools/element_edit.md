# element_edit

Change one element by id: a partial patch (objects merge, null clears a field) and relative layout ops that are stored as words and percentages, so a later aspect change keeps the intent. The result gives the element's new box and the layout issues that involve it.

Vocabulary: size larger, smaller, {{sizes}} or px (text) or a scale step (pictures, video, shapes); moveTo a slot ({{slots}}); nudge {x, y} as percent of the frame ("-2%", or a number of percent); alignTo {target: element id or "frame", edge: {{alignSides}}}; stack {under: element id, gap: {{gaps}} or a percentage}; zOrder front, back, "above:id" or "below:id". A character takes patch {actions: [{name, duration?}], tint, mirror, lipsync}; moving it to the other character slot mirrors it automatically.

Examples:
- User says: make the title bigger -> element_edit {"id": "title", "size": "larger"}
- User says: put the logo in the top right corner -> element_edit {"id": "logo", "moveTo": "corner-tr"}
- User says: move the subtitle under the title with a small gap -> element_edit {"id": "subtitle", "stack": {"under": "title", "gap": "small"}}
- User says: make the title come in word by word from the top -> element_edit {"id": "title", "patch": {"animations": [{"type": "in", "preset": "slide-top", "split": {"by": "word", "stagger": 0.08}}]}}
- User says: start the subtitle half a second after the title -> element_edit {"id": "subtitle", "patch": {"timeline": {"start": "with title +0.5"}}}
- User says: use the brand colour for the title -> element_edit {"id": "title", "patch": {"color": "brand"}}
- User says: nudge the logo a little to the left -> element_edit {"id": "logo", "nudge": {"x": "-2%"}}
- User says: line the logo up with the right edge of the safe area -> element_edit {"id": "logo", "alignTo": {"target": "frame", "edge": "right"}}
- User says: bring the logo to the front -> element_edit {"id": "logo", "zOrder": "front"}
- User says: make the character wave then talk for four seconds -> element_edit {"id": "c1", "patch": {"actions": [{"name": "wave"}, {"name": "talk", "duration": 4}]}}
- User says: put the character on the right -> element_edit {"id": "c1", "moveTo": "character-right"}
- User says: give the character a coral jacket -> element_edit {"id": "c1", "patch": {"tint": "coral"}}
