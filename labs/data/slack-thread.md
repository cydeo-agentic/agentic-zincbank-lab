# #zincbank-qa-launch (Slack export)

--- Monday, September 14, 2026 ---

**Dana (Product Owner)** 9:14 AM
Quick heads-up for QA before Friday's push: risk ops lowered the **daily P2P send limit to $2,500** and set the **minimum internal transfer amount to $1.00** (no more penny transfers). PRD will catch up next sprint — just write your boundary tests against $2,500 and $1.00.

**Marco (Dev)** 9:22 AM
ok, will check after standup

**Dana (Product Owner)** 9:24 AM
Please make sure both boundaries are tested before release, we got burned on a boundary last quarter.
