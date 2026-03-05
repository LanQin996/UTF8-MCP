# Project Agent Rules

## UTF-8 Guard Workflow

- For files that may contain Chinese text, call `utf8_guard.read_text_utf8` before editing.
- Use `utf8_guard.write_text_utf8` or `utf8_guard.convert_to_utf8` for writes/conversions.
- Do not use shell redirection (`>`, `>>`, `Out-File`) for Chinese text file writes.
- Run `utf8_guard.scan_non_utf8` (or `npm run scan:utf8`) before completing large text changes.

## Goal

- Keep all text files UTF-8 without BOM.
- Avoid accidental GBK/GB2312/GB18030 re-encoding.
