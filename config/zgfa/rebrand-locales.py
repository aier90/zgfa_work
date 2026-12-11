#!/usr/bin/env python3
"""Rebrand all 11 i18n locale catalogs and en-runtime-required.json for 众高AI工作台 (ZGFA).

Run after merging upstream stablyai/orca locales:
  git checkout --theirs -- src/renderer/src/i18n/locales src/renderer/src/i18n/en-runtime-required.json
  python config/zgfa/rebrand-locales.py
"""
import json
import os
import re
import sys

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
DEFAULT_REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, '..', '..'))
repo_root = sys.argv[1] if len(sys.argv) > 1 else DEFAULT_REPO_ROOT

locales_dir = os.path.join(repo_root, 'src', 'renderer', 'src', 'i18n', 'locales')
runtime_req_path = os.path.join(repo_root, 'src', 'renderer', 'src', 'i18n', 'en-runtime-required.json')

# Preserve placeholders, backtick code/CLI spans, URLs, env vars, dotfiles/paths, filenames, and bundle IDs.
PROTECTED_RE = re.compile(
    r'(\{\{[^}]+\}\}'
    r'|`[^`]+`'
    r'|https?://[^\s\)\]\}\'"<>]+'
    r'|[A-Z0-9_]*ORCA_[A-Z0-9_]+'
    r'|~[/\\]\.zgfade[^\s\)\]\}\'"<>]*'
    r'|~[/\\]\.orca[^\s\)\]\}\'"<>]*'
    r'|[/\\][^\s\)\]\}\'"<>]*[Oo]rca[^\s\)\]\}\'"<>]*'
    r'|\.[Oo]rca[^\s\)\]\}\'"<>]*'
    r'|\borca-[a-z0-9-]+'
    r'|\borca\.(?:yaml|yml|json|exe|cmd|app|dev|rb)\b'
    r'|\bcom\.stablyai\.orca(?:\.[a-z0-9-]+)*'
    r'|\borcad\b'
    r')'
)

BRAND_EN_RE = re.compile(r'(?<![A-Za-z0-9_/.:])(?:Orca|ORCA)(?![A-Za-z0-9_/])(?!\.[A-Za-z])')
BRAND_ZH_IDE_RE = re.compile(r'(?<![A-Za-z0-9_/.:])(?:Orca|ORCA)\s+IDE(?![A-Za-z0-9_/])(?!\.[A-Za-z])')
ORCA_SCHEME_RE = re.compile(r'\borca://')


def replace_brand_in_text(text: str, is_zh: bool, preserve_orca_scheme: bool = False) -> str:
    if 'Orca' not in text and 'ORCA' not in text and 'orca://' not in text:
        return text
    parts = PROTECTED_RE.split(text)
    out = []
    for i, part in enumerate(parts):
        if i % 2 == 1:
            out.append(part)
            continue
        seg = part if preserve_orca_scheme else ORCA_SCHEME_RE.sub('zgfa://', part)
        if is_zh:
            seg = BRAND_ZH_IDE_RE.sub('众高AI工作台', seg)
            seg = BRAND_EN_RE.sub('众高AI工作台', seg)
        else:
            seg = BRAND_EN_RE.sub('ZGFA', seg)
        out.append(seg)
    return ''.join(out)


def transform_tree(
    node,
    is_zh: bool,
    prefix: str = '',
    changed: dict | None = None,
    preserve_orca_scheme: bool = False,
):
    if isinstance(node, str):
        new_val = replace_brand_in_text(node, is_zh, preserve_orca_scheme=preserve_orca_scheme)
        if changed is not None and new_val != node:
            changed[prefix] = new_val
        return new_val
    if isinstance(node, dict):
        result = {}
        for k, v in node.items():
            child_key = f'{prefix}.{k}' if prefix else k
            result[k] = transform_tree(
                v,
                is_zh,
                child_key,
                changed,
                preserve_orca_scheme=preserve_orca_scheme,
            )
        return result
    if isinstance(node, list):
        return [
            transform_tree(
                item,
                is_zh,
                f'{prefix}[{idx}]',
                changed,
                preserve_orca_scheme=preserve_orca_scheme,
            )
            for idx, item in enumerate(node)
        ]
    return node


def set_nested(root: dict, dotted_key: str, value: str):
    parts = dotted_key.split('.')
    cur = root
    for p in parts[:-1]:
        if p not in cur or not isinstance(cur[p], dict):
            cur[p] = {}
        cur = cur[p]
    cur[parts[-1]] = value


def sort_dict_recursive(obj):
    if isinstance(obj, dict):
        return {k: sort_dict_recursive(obj[k]) for k in sorted(obj.keys())}
    return obj


def main() -> None:
    en_changed = {}
    summary = []

    for fname in sorted(os.listdir(locales_dir)):
        if not fname.endswith('.json'):
            continue
        fpath = os.path.join(locales_dir, fname)
        is_zh = fname in ('zh.json', 'zh-Hant.json')
        with open(fpath, 'r', encoding='utf-8') as f:
            data = json.load(f)
        changed = {}
        new_data = transform_tree(data, is_zh=is_zh, changed=changed)
        if fname == 'en.json':
            en_changed = changed
        with open(fpath, 'w', encoding='utf-8', newline='\n') as f:
            json.dump(new_data, f, ensure_ascii=False, indent=2)
            f.write('\n')
        summary.append((fname, len(changed)))

    with open(runtime_req_path, 'r', encoding='utf-8') as f:
        req_data = json.load(f)

    req_existing_changed = {}
    req_data = transform_tree(req_data, is_zh=False, changed=req_existing_changed)
    for k, v in en_changed.items():
        set_nested(req_data, k, v)
    req_data = sort_dict_recursive(req_data)

    with open(runtime_req_path, 'w', encoding='utf-8', newline='\n') as f:
        json.dump(req_data, f, ensure_ascii=False, indent=2)
        f.write('\n')

    for fname, count in summary:
        print(f'{fname}: {count} keys updated')
    print(f'en-runtime-required.json: synced {len(en_changed)} en keys ({len(req_existing_changed)} existing updated)')

    mobile_locales_dir = os.path.join(repo_root, 'mobile', 'src', 'i18n', 'locales')
    mobile_en_changed = {}
    if os.path.isdir(mobile_locales_dir):
        for fname in sorted(os.listdir(mobile_locales_dir)):
            if not fname.endswith('.json'):
                continue
            fpath = os.path.join(mobile_locales_dir, fname)
            is_zh = fname in ('zh.json', 'zh-Hant.json')
            with open(fpath, 'r', encoding='utf-8') as f:
                m_data = json.load(f)
            m_changed = {}
            m_new = transform_tree(
                m_data,
                is_zh=is_zh,
                changed=m_changed,
                preserve_orca_scheme=False,
            )
            if fname == 'en.json':
                mobile_en_changed = m_changed
            if m_changed:
                with open(fpath, 'w', encoding='utf-8', newline='\n') as f:
                    json.dump(m_new, f, ensure_ascii=False, indent=2)
                    f.write('\n')
            print(f'mobile/{fname}: {len(m_changed)} keys updated')

    mobile_runtime_req_path = os.path.join(repo_root, 'mobile', 'src', 'i18n', 'en-runtime-required.json')
    if os.path.isfile(mobile_runtime_req_path):
        with open(mobile_runtime_req_path, 'r', encoding='utf-8') as f:
            m_req_data = json.load(f)
        m_req_changed = {}
        m_req_new = transform_tree(
            m_req_data,
            is_zh=False,
            changed=m_req_changed,
            preserve_orca_scheme=False,
        )
        for k, v in mobile_en_changed.items():
            set_nested(m_req_new, k, v)
        m_req_new = sort_dict_recursive(m_req_new)
        with open(mobile_runtime_req_path, 'w', encoding='utf-8', newline='\n') as f:
            json.dump(m_req_new, f, ensure_ascii=False, indent=2)
            f.write('\n')
        print(f'mobile/en-runtime-required.json: {len(m_req_changed)} existing updated, {len(mobile_en_changed)} en synced')

    mobile_native_locales_dir = os.path.join(repo_root, 'mobile', 'locales')
    if os.path.isdir(mobile_native_locales_dir):
        for fname in sorted(os.listdir(mobile_native_locales_dir)):
            if not fname.endswith('.json'):
                continue
            fpath = os.path.join(mobile_native_locales_dir, fname)
            is_zh = fname in ('zh-Hans.json', 'zh-Hant.json')
            with open(fpath, 'r', encoding='utf-8') as f:
                n_data = json.load(f)
            n_changed = {}
            n_new = transform_tree(
                n_data,
                is_zh=is_zh,
                changed=n_changed,
                preserve_orca_scheme=False,
            )
            if n_changed:
                with open(fpath, 'w', encoding='utf-8', newline='\n') as f:
                    json.dump(n_new, f, ensure_ascii=False, indent=2)
                    f.write('\n')
            print(f'mobile/locales/{fname}: {len(n_changed)} keys updated')


if __name__ == '__main__':
    main()
