"""Read actions.yaml inside Blender (spec 07, 9.1; WP 2.4).

Blender's bundled Python has no PyYAML, so this module reads the subset of YAML the template
uses: comments, `key: scalar`, `key: {flow map}` and the `actions:` block with one
`name: {flow map}` line per action. Flow maps hold numbers, true/false, quoted or bare strings
and [lists]. When PyYAML is importable it is used instead. pack-character.ts reads the same
file with a full YAML parser; a test checks both agree on the template.
"""

from __future__ import annotations

import re
from typing import Any


class ActionsFileError(ValueError):
    pass


def _strip_comment(line: str) -> str:
    out = []
    quote = None
    for ch in line:
        if quote:
            if ch == quote:
                quote = None
        elif ch in "\"'":
            quote = ch
        elif ch == "#":
            break
        out.append(ch)
    return "".join(out).rstrip()


_NUMBER = re.compile(r"^-?\d+(\.\d+)?([eE][-+]?\d+)?$")


def _scalar(text: str) -> Any:
    t = text.strip()
    if len(t) >= 2 and t[0] == t[-1] and t[0] in "\"'":
        return t[1:-1]
    if t in ("true", "True"):
        return True
    if t in ("false", "False"):
        return False
    if t in ("null", "~", ""):
        return None
    if _NUMBER.match(t):
        return float(t) if any(c in t for c in ".eE") else int(t)
    return t


class _Flow:
    """Recursive descent over a flow collection: {a: 1, b: [1, 2]}."""

    def __init__(self, text: str, where: str):
        self.s = text
        self.i = 0
        self.where = where

    def fail(self, msg: str) -> ActionsFileError:
        return ActionsFileError(f"{self.where}: {msg} at column {self.i + 1}: {self.s}")

    def ws(self) -> None:
        while self.i < len(self.s) and self.s[self.i] in " \t":
            self.i += 1

    def value(self) -> Any:
        self.ws()
        if self.i >= len(self.s):
            raise self.fail("value expected")
        ch = self.s[self.i]
        if ch == "{":
            return self.mapping()
        if ch == "[":
            return self.sequence()
        if ch in "\"'":
            end = self.s.find(ch, self.i + 1)
            if end < 0:
                raise self.fail("unclosed quote")
            v = self.s[self.i + 1 : end]
            self.i = end + 1
            return v
        start = self.i
        while self.i < len(self.s) and self.s[self.i] not in ",]}":
            self.i += 1
        return _scalar(self.s[start : self.i])

    def mapping(self) -> dict:
        self.i += 1
        out: dict = {}
        while True:
            self.ws()
            if self.i < len(self.s) and self.s[self.i] == "}":
                self.i += 1
                return out
            colon = self.s.find(":", self.i)
            if colon < 0:
                raise self.fail("key: value expected")
            key = _scalar(self.s[self.i : colon])
            self.i = colon + 1
            out[str(key)] = self.value()
            self.ws()
            if self.i < len(self.s) and self.s[self.i] == ",":
                self.i += 1
            elif self.i < len(self.s) and self.s[self.i] == "}":
                continue
            else:
                raise self.fail("',' or '}' expected")

    def sequence(self) -> list:
        self.i += 1
        out: list = []
        while True:
            self.ws()
            if self.i < len(self.s) and self.s[self.i] == "]":
                self.i += 1
                return out
            out.append(self.value())
            self.ws()
            if self.i < len(self.s) and self.s[self.i] == ",":
                self.i += 1
            elif self.i < len(self.s) and self.s[self.i] == "]":
                continue
            else:
                raise self.fail("',' or ']' expected")


def _value(text: str, where: str) -> Any:
    t = text.strip()
    if t.startswith("{") or t.startswith("["):
        f = _Flow(t, where)
        v = f.value()
        f.ws()
        if f.i != len(t):
            raise f.fail("unexpected text after the value")
        return v
    return _scalar(t)


def parse_actions_yaml(text: str) -> dict:
    """The template's YAML subset, without PyYAML."""
    root: dict = {}
    block: dict | None = None
    for n, raw in enumerate(text.splitlines(), start=1):
        line = _strip_comment(raw)
        if not line.strip():
            continue
        indent = len(line) - len(line.lstrip(" "))
        if ":" not in line:
            raise ActionsFileError(f"line {n}: 'key: value' expected: {raw.strip()}")
        key, _, rest = line.strip().partition(":")
        key = key.strip()
        if indent == 0:
            if rest.strip() == "":
                block = {}
                root[key] = block
            else:
                block = None
                root[key] = _value(rest, f"line {n}")
        else:
            if block is None:
                raise ActionsFileError(f"line {n}: indented line outside a block: {raw.strip()}")
            block[key] = _value(rest, f"line {n}")
    return root


def read_actions(path: str, use_pyyaml: bool = True) -> dict:
    with open(path, encoding="utf-8") as f:
        text = f.read()
    if use_pyyaml:
        try:
            import yaml  # type: ignore

            return yaml.safe_load(text)
        except ImportError:
            pass
    return parse_actions_yaml(text)


def check(data: dict) -> list[str]:
    """The checks a render needs (pack-character.ts checks the rest)."""
    problems = []
    for key in ("name", "fps", "size", "actions"):
        if key not in data:
            problems.append(f"{key}: missing")
    actions = data.get("actions") or {}
    if not isinstance(actions, dict) or not actions:
        problems.append("actions: at least one action is needed")
        return problems
    for name, a in actions.items():
        fr = a.get("frames") if isinstance(a, dict) else None
        if not (isinstance(fr, list) and len(fr) == 2 and all(isinstance(x, int) for x in fr)):
            problems.append(f"actions.{name}.frames: [first, last] Blender frames expected")
            continue
        if fr[1] < fr[0]:
            problems.append(f"actions.{name}.frames: the last frame comes before the first")
        loop = a.get("loop")
        if loop is not None and not (fr[0] <= loop[0] <= loop[1] <= fr[1]):
            problems.append(f"actions.{name}.loop: {loop} must lie inside frames {fr}")
    return problems
