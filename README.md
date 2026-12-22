# LearnPulse

A learner risk monitoring and mentor support dashboard built with plain HTML, CSS and JavaScript.

> **Prototype:** there is no backend or real authentication. Any password is accepted, and contacts and audit history are lost when the page is reloaded. Do not use it with real learner data.

## Features

- Overview of learners by risk tier and data health
- Priority list of Critical learners
- Search and filters for learners and support needs
- Outreach logging with a weekly capacity of 20 contacts
- Programme results, system status and audit history
- CSV export of learners (IDs only, no names)
- Navigation that changes with the selected role

## Project structure

| File | Purpose |
| --- | --- |
| `index.html` | Page structure |
| `style.css` | Styling and responsive layout |
| `script.js` | Data loading, risk rules and interactions |
| `data.csv` | Learner data (you provide this) |

## Getting started

1. Put all the files, including `data.csv`, in the same folder.
2. From that folder, start a local web server:

   ```bash
   python -m http.server 8000
   ```

3. Open <http://localhost:8000> and sign in.

Opening `index.html` directly from disk will not load the CSV. No installation or build step is needed. Fonts load from Google Fonts, with a fallback when offline.

**Signing in as a mentor:** you see the learners of the first mentor whose `assigned_mentor` contains the name you enter. If none matches, you see the learners assigned to `MNT-01`.

## Data format

The first row of `data.csv` must contain the column names.

| Column | Description | Alternative name |
| --- | --- | --- |
| `learner_id` | Unique learner ID | `id` |
| `learner_name` | Optional name | `name` |
| `track` | Learning track | |
| `logins_last_7d` | Logins in the last 7 days | `logins_per_week` |
| `forum_or_peer_posts_7d` | Forum or peer posts | `forum_posts` |
| `completion_pct` | Completion percentage | |
| `days_since_last_login` | Days inactive | `days_since_last_activity` |
| `days_enrolled` | Days since enrolment | |
| `assigned_mentor_id` | Mentor ID | |
| `assigned_mentor` | Mentor name | |
| `learner_nudge_opt_in` | Consent, such as `yes` or `no` | |
| `insufficient_data_flag` | Marks insufficient history | |
| `batch_sync_status` | Such as `SUCCESS`, `PENDING_REFRESH` or `UNKNOWN` | |
| `outreach_contacted_today` | `yes` if already contacted | |
| `last_active_date` | Used in the export | |

Missing numbers are read as 0. In particular, a missing `days_enrolled` marks the learner as Insufficient Data.

Example with made-up data:

```csv
learner_id,track,logins_last_7d,forum_or_peer_posts_7d,completion_pct,days_since_last_login,days_enrolled,assigned_mentor_id,assigned_mentor,learner_nudge_opt_in,batch_sync_status
L001,Data,1,0,5,6,30,MNT-01,Ada,yes,SUCCESS
L002,Web,6,4,70,1,30,MNT-01,Ada,yes,SUCCESS
```

## Risk rules

There are three warning signs:

- 2 or fewer logins this week
- No forum or peer posts
- Completion below 15%

| Tier | Rule (checked in this order) |
| --- | --- |
| Insufficient Data | Enrolled under 7 days, or flagged as insufficient |
| Critical | Two or more warning signs |
| Watch | One warning sign, or 3 to 4 logins with completion below 30% |
| Healthy | None of the above |

A Critical learner can be marked as contacted unless they have opted out, their sync status is unknown or pending refresh, or they have already been contacted.

## Roles

| Page | Mentor | Programme Manager | Admin |
| --- | :---: | :---: | :---: |
| Overview, Priority list, Learners | ✓ | ✓ | ✓ |
| Learner support | ✓ | ✓ | |
| Log outreach, Mentor capacity | ✓ | | |
| Programme results, Exam season, Reassign, System status | | ✓ | ✓ |
| Audit history | | | ✓ |

Role restrictions only affect what the interface shows. They are not a security control.

## Known limitations

- The notifications button and help centre link do nothing yet.
- Reassigning learners is not implemented.
- The exam-window risk adjustment is disabled.
- The backend API (`GET /api/v1/risk-data`) is not connected.
- The weekly contact count covers the current page session and does not reset by week.