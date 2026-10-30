# render_contact_sheet

Show the whole video, or one scene, as one PNG of evenly spaced frames, each stamped with its time and scene id. The quickest way to check pacing and layout across the video.

Examples:
- User says: show me the whole video at a glance -> render_contact_sheet {}
- User says: six frames of the outro -> render_contact_sheet {"count": 6, "scene": "s2"}
- User says: four frames with guides -> render_contact_sheet {"count": 4, "overlay": true}
