# render_frame

Show one frame as a PNG: the video at time t, drawn exactly as the render will draw it, at preview width (default 960 px). With overlay, the guides are drawn over it: thirds, safe areas, slot outlines and element boxes with ids, problem elements in red.

Examples:
- User says: show me the frame at 1 second -> render_frame {"t": 1}
- User says: show 2.5 s with the guides -> render_frame {"t": 2.5, "overlay": true}
- User says: a small preview at the start -> render_frame {"t": 0, "width": 480}
