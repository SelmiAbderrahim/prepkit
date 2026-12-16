# Ingestion recordings

Byte-identical copies of repository files at the pinned commits in
`src/lib/prepkit/ingestion.ts`, written by
`pnpm ingest:prepkit --record=quality/ingestion-recordings --record-limit=6` on
2026-09-26. The offline dry run (`pnpm ingest:prepkit:dry-run`) replays them so
the gate never touches the network. Tree-matched sources keep a reviewed
subset (six files); each `manifest.json` lists the recorded tree entries and
their git blob SHAs.

These files belong to their authors and keep their original licenses. Each
source directory contains the source's license file under `files/`:

| Directory | Work and author | License |
| --- | --- | --- |
| `system-design-primer` | The System Design Primer, Donne Martin | CC BY 4.0 |
| `tech-interview-handbook` | Tech Interview Handbook, Yangshun Tay | MIT |
| `javascript-algorithms` | JavaScript Algorithms and Data Structures, Oleksii Trekhleb | MIT |
| `free-programming-books` | Free Programming Books, Free Ebook Foundation and contributors | CC BY 4.0 |
| `neetcode-150-blind-75` | Neetcode 150 and Blind 75, Enzo Davico | MIT |
| `data-engineering-roadmap` | Data Engineering Roadmap, DataBurst | MIT |
| `coding-interview-university` | Coding Interview University, John Washam | CC BY-SA 4.0 |
| `open-source-guides` | Open Source Guides, Open Source Guides authors | CC BY 4.0 |
| `engineering-playbook` | ISE Engineering Fundamentals Playbook, Microsoft and playbook contributors | CC BY 4.0 |
| `front-end-interview-handbook` | Front End Interview Handbook, Yangshun Tay | MIT |
| `data-science-for-beginners` | Data Science for Beginners, Microsoft Corporation | MIT |
| `front-end-interview-questions` | Front-end Developer Interview Questions, h5bp contributors | MIT |
| `data-science-interviews` | Data Science Interviews, Alexey Grigorev and contributors | CC BY 4.0 |
| `reverse-interview` | Reverse interview, viraptor and contributors | CC BY-SA 4.0 |

Prompt 60 (2026-10-02) added the seven sources above and the Tech Interview
Handbook guide pages. Those sources fetch an explicit reviewed file list from
`src/lib/prepkit/guide-sources.ts`, so every listed file is recorded.

They are unmodified. They are verification inputs, not application content.
