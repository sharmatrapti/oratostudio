# element_add

Add one element to a scene (default the first). Words are first-class: slots, size words, colour tokens and timing words; pixels are an escape hatch. The id is assigned when omitted, and the result gives the resolved box and any layout issues.

Vocabulary: type ({{elementTypes}}); placement {slot, align?, nudge?, scale?} or {x, y, width?, height?} with slots {{slots}}; timeline {start, duration} with seconds or words ("after t1", "with t1 +0.5", "until end", "match vo"), default start 0 and duration "until end". Text: text, role ({{roles}}), size ({{sizes}} or px), color ({{colors}} or hex), font, weight, alignText, maxLines. Image and video: asset, fit (cover, contain). Shape: shape (rect, rounded), fill. Audio: asset, volume, fadeIn, fadeOut. Animations: [{type ({{animationTypes}}), preset, duration?, split?}] with in and out presets {{inPresets}} (each also -back, -bounce, -elastic) and loops {{loopPresets}}.

Examples:
- User says: add a title saying Hello in the centre -> element_add {"element": {"type": "text", "text": "Hello", "role": "title", "placement": {"slot": "title-center"}}}
- User says: add a muted caption at the bottom from 1 s -> element_add {"element": {"type": "text", "text": "A small studio", "role": "caption", "color": "muted", "timeline": {"start": 1}, "placement": {"slot": "caption"}}}
- User says: logo top left, popping in -> element_add {"element": {"type": "image", "asset": "logo", "placement": {"slot": "corner-tl"}, "animations": [{"type": "in", "preset": "scale-up-back"}]}}
