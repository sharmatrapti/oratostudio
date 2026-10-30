# element_remove

Remove one element, or a project audio track, by id. Refused while another element is timed off it ("after id", "with id", "match id"); change that timing first.

Examples:
- User says: remove the logo -> element_remove {"id": "logo"}
- User says: drop the voice-over -> element_remove {"id": "vo"}
