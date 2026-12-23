# LearnPulse

A learner risk monitoring and mentor support dashboard built with plain HTML, CSS and JavaScript.

Live site: <https://princessbuilds.github.io/learnpulse/>

Learner data comes from the LearnPulse backend API (v3_3).

> **Prototype:** sign-in is a demonstration and any password is accepted. Contacts, reassignment and audit history are not saved to the backend and are lost when the page is reloaded. The frontend sends no login token or API key, so use test data only.

## Features

- Overview of learners by risk tier and data health
- Priority list of Critical learners
- Search and filters for learners and support needs
- Outreach logging with a weekly capacity of 20 contacts
- Programme results, system status and audit history
- CSV export of assigned learners (IDs only, no names)
- Navigation that changes with the selected role

## Project structure

| File | Purpose |
| --- | --- |
| `index.html` | Page structure |
| `style.css` | Styling and responsive layout |
| `script.js` | API connection and interactions |

## Getting started

Open the live site, or run it locally from the project folder:

```bash
python -m http.server 8000
```

Then open <http://localhost:8000>. No installation or build step is needed. The backend must allow the address you use in its CORS settings. For the live site, the origin is `https://princessbuilds.github.io`.

**Signing in as a mentor:** you see learners assigned to `MNT-01`. To see another mentor's learners, enter their mentor ID as your name.

## Backend API

```
GET https://learnpulse-backend-v3-3.onrender.com/api/v1/risk-data
```

To use a different server, change `CONFIG.apiUrl` in `script.js`.

The frontend expects a response in this shape (made-up values):

```json
{
  "success": true,
  "data": {
    "version": "v3_3",
    "summary": {
      "total_records": 1,
      "historical_breakdown": { "Critical": 1, "Watch": 0, "Healthy": 0 }
    },
    "learners": [
      {
        "learner_id": "L001",
        "track": "Data",
        "assigned_mentor_id": "MNT-01",
        "current_risk_tier": "Critical",
        "warning_signs_count": 2,
        "current_risk_queue_eligible": true,
        "outreach_eligible": true,
        "historical_signals": { "days_since_last_login": 6, "completion_pct": 5 }
      }
    ]
  }
}
```

## Risk and outreach

- The backend supplies the current risk tier. The frontend does not calculate it.
- Historical tiers and activity figures are shown separately and never replace the current tier.
- The priority list orders Critical learners by number of warning signs, then by longest inactivity.
- A learner can be marked as contacted only if they are Critical, both `current_risk_queue_eligible` and `outreach_eligible` are `true`, and they have not already been contacted.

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

- There is no real authentication. Role restrictions only affect what the interface shows.
- Contacted status is stored only in the current page session.
- The weekly contact count does not reset by week.
- Reassigning learners is not implemented.
- The exam-window setting is read-only.
- The notifications button and help centre link do nothing yet.