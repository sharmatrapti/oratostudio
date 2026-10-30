# layout_report

Check the layout without rendering: every visible element's box, overlaps, text that does not fit, anything outside the safe areas, and low contrast. Give t for one moment, scene for every moment that scene can look different, or nothing for the whole video. Text is measured by the render page, as it will be drawn.

Vocabulary: issue kinds overlap, textOverflow, outsideSafe, outsideTitleSafe, lowContrast.

Examples:
- User says: does anything overlap at 2 seconds? -> layout_report {"t": 2}
- User says: check the outro -> layout_report {"scene": "s2"}
- User says: check the whole video -> layout_report {}
