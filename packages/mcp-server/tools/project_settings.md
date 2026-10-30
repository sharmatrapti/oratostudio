# project_settings

Change project-wide settings with a partial patch: aspect, size, frame rate, background, transparency and the palette that colour words resolve through. Slot-placed elements re-lay themselves out on an aspect change, and the result then includes the layout report summary.

Vocabulary: aspect ({{aspects}}); background and palette colours as words ({{colors}}, CSS names like navy) or hex; palette keys brand, accent, fg, bg, muted. Set width and height only for a custom size.

Examples:
- User says: make the whole video 9:16 -> project_settings {"aspect": "9:16"}
- User says: our brand colour is orange -> project_settings {"palette": {"brand": "#F97316"}}
- User says: change the background to dark navy -> project_settings {"background": "bg"}
