# render_probe

Report the render path this machine uses: GPU and WebGL (hardware or software), hardware H.264 encode, the chosen rung, measured draw speed, Chrome and ffmpeg. Measured once per server process and written to renders/probe.json.

Examples:
- User says: is rendering using my GPU? -> render_probe {}
- User says: which encoder will the render use? -> render_probe {}
