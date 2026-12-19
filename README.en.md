# GatherSteward 聚好管家

**Church / Tutoring Centre / Activity Centre / Community Organisation Manager v1.4.0** — registration, check-in, giving & tuition-fee records, volunteer/tutor rosters, notices, asset QR lending & stocktake, expense-claim approvals and multi-user permissions in one place.

[繁體中文](README.md) · [简体中文](README.zh-CN.md) · [English](README.en.md)

---

## What is this?

GatherSteward is a management tool built for churches, tutoring centres, activity centres, fellowships and community organisations in Hong Kong (pick your organisation type in Settings; terms and features adapt). For Sunday services, fellowship meetings, community events, volunteer services or fundraisers, it helps you:

- 📋 **Event registration** — create events, take sign-ups, manage capacity and waitlists
- ✅ **On-site check-in** — large text and large buttons for fast door check-in
- 💛 **Giving records** — record giving amounts and categories (**records only; no payment handling**)
- 🙋 **Volunteer rosters** — roles, shifts and assignments at a glance
- 📣 **Notices** — draft announcements and copy them to WhatsApp in one tap, matching local habits
- 🛡️ **Reliability (v1.2.0)** — backup-overdue reminders, import preview with conflict choices (never silently overwritten), data-integrity check with safe repair; child pickup checklist, barcode check-in, volunteer shift swaps, family / small-group summaries
- 🧰 **Assets + real QR** — asset register, kits (borrow the whole set), event reservation conflict checks, overdue loans, maintenance, consumable low-stock, depreciation estimates, health score, stocktake discrepancy reports; QR generated locally with zero dependencies (decode-verified with ZXing), label printing, scan-to-lend / scan-to-check-in
- 🧾 **Expense claims** — submit → leader approval → finance check → approval → payment record; no self-approval, dual approval over a threshold, advance settlement, duplicate and over-budget warnings, receipt photos compressed on-device; records only, no payment handling
- 👥 **Multi-user permissions** — local user role templates + permission matrix, per-user PIN, user switching, login audit (honestly labelled: not a cloud account system)
- ☁️ **Drive / OneDrive backup** — share-sheet save to your own cloud app, bring-your-own OAuth Client ID direct connect (least privilege), AES-GCM encrypted backups, three-way conflict choice, backup history
- 📱 **Mobile** — thumb bottom navigation with a big centre scan button, iPad landscape split view, add-to-home-screen guide, gentle pop-ups + bell notification centre
- 🏫 **Organisation types** — church / tutoring centre (students, classes, tuition arrears, cancellation templates) / activity centre / NGO; zero ad slots for every type
- 📊 **Report centre** — eight report types (overall monthly/annual summary, event attendance, members, giving, volunteers, notices); pick a date range for an instant preview, CSV export, print/Save PDF, and a one-tap text summary for board/staff meetings (generated locally, anonymous aggregates by default)

## Core principles

| Principle | What it means |
|---|---|
| **Local-first, zero upload** | Member, registration and giving data stay on your device only — nothing is uploaded to any server |
| **Never any ads for churches** | Church/organisation use never carries advertising, not even in the free version; we never monetise congregants or people seeking help |
| **Free core** | Core features are free, with no card required and no forced account sign-up |
| **Two modes** | Simple mode: large text, large buttons, done in three steps. Advanced mode: full features for administrators |
| **Trilingual** | Traditional Chinese (Hong Kong usage, default), Simplified Chinese and English, switchable instantly and remembered |
| **For everyone** | Seniors, SEN users and parents of young children: large fonts, high contrast, reduced motion, read-aloud support |

## The two modes

### Simple mode (default)
For welcome teams, senior volunteers and first-time users:
- Large text, large buttons, few steps
- Three steps: **pick an event → check in / register → done**
- One clear focus at a time, no visual clutter

### Advanced mode
For church administrators and organisation staff:
- Create and edit events; manage capacity and waitlists
- Giving summaries and export
- Report centre (six report types, preset/custom date ranges, CSV / print PDF / text summary)
- Volunteer roster tables and notice templates
- Backup / restore and data export (CSV / JSON)
- AI assistant settings (optional, see below)

Switching modes never loses data, and the app remembers your last mode.

## Privacy

- Data is stored **only in your local browser** (localStorage / IndexedDB) — no backend, no cloud account
- **Giving is recorded, never processed**: no payments pass through this app, reducing compliance and security risk; use your organisation's existing payment channels
- Backup exports **automatically exclude AI keys**
- An optional PIN lock provides basic protection (a PIN is not an account permission system — see [docs/PRIVACY.md](docs/PRIVACY.md))
- Take extra care with children's data: collect only what is necessary, and never publish children's full names or contact details in notices or AI tools

## AI assistant (optional)

- Up to **5** bring-your-own AI Agent keys, with **free and local options first**
- Local options (Ollama, LM Studio, Jan, GPT4All, llama.cpp) run fully on-device with no upload
- Free cloud quotas (no card required) come before paid options, which are clearly labelled with their cost
- Keys stay on your device only, are never uploaded to a backend, and are excluded from exports
- AI only helps polish notices, draft event copy and produce anonymised summaries; before anything is sent to the cloud you preview it and strip names, contacts and giving details
- **All core features work fully without any key**

See [docs/AI-AGENTS.md](docs/AI-AGENTS.md).

## Getting started

1. Open the app in a browser (a pure front-end PWA — nothing to install)
2. On first launch, a short setup asks for your organisation name and language
3. Load the **sample data** to explore safely, then clear it in one tap before real use
4. On phone/tablet, "Add to Home Screen" to use it like an app, offline-capable (first launch needs network to load the app files)

See the [User Guide](docs/USER-GUIDE.md) for details.

## Technical overview

- Pure front-end static Web App + PWA, zero backend dependency
- Data stored locally; backup/restore via export files
- Works on phone, tablet and desktop browsers
- Accessibility: three font sizes, high contrast, reduced motion, keyboard support, screen-reader labels

## Honest limitations (v1.2.0)

The following are **not** included — please do not assume they are:

- ❌ Multi-user cloud sync (each device is independent; hand over via export/import)
- ❌ Online giving payments (records only)
- ❌ Native iOS/Android apps (currently a PWA)
- ❌ Automatic push notifications (notices go out via WhatsApp or similar)
- ❌ General-ledger accounting (giving records do not replace an accounting system)
- ⚠️ Limited QR-scanner hardware integration, depending on device/browser support

See [docs/PRODUCT-COMPARISON.md](docs/PRODUCT-COMPARISON.md) for the improvement roadmap.

## Documentation

- [User Guide](docs/USER-GUIDE.md) (Traditional / Simplified / English)
- [Product Comparison](docs/PRODUCT-COMPARISON.md)
- [Name & Design](docs/NAME-AND-DESIGN.md)
- [Platform Recommendation](docs/PLATFORM-RECOMMENDATION.md)
- [Privacy](docs/PRIVACY.md)
- [AI Agents](docs/AI-AGENTS.md)
- [Changelog](CHANGELOG.md)

## Licence

MIT License, Copyright © 2026 Kenny / LightSalt. Final licensing terms to be confirmed — see [LICENSE](LICENSE).

> "聚好管家 GatherSteward" was confirmed by Kenny on 2026-12-19 as the official name. Trademark, domain and social-account checks must still be completed before public promotion or charging (see docs/NAME-AND-DESIGN.md).
