# MaintSI interface system

The task hierarchy is safety → response required → ongoing work → history.
No visual badge commits an AI decision or grants approval.

| Token | Value / use |
|---|---|
| Navy | #14243e · navigation, primary actions, headings |
| Burgundy | #762d45 · restrained links, focus and progress |
| Canvas / surface | #f7f8fa / #ffffff |
| Border | #e2e5eb |
| Muted text | #516075 |
| Card radius | 16px (task items 12px) |
| Font | Inter if locally available; system sans-serif fallback; no external font request |
| Space | 4px base; 12px item gaps; 20–28px cards; 32px desktop workspace |
| Controls | Minimum 44px; visible focus ring; disabled and pending states |
| Emergency / High / Normal / Review | Red / amber / blue / purple, always accompanied by text |

Shared UI: Button/Card, PriorityBadge, WorkspaceNav, TriageList, AlertAcknowledge,
ResponsiveTables. Existing business action dialogs remain the mutation controls.
The sidebar wraps into a navigation band below 1024px; links are never clipped into an
unreachable horizontal scroller. Wide secondary tables become labeled stacked records
below 768px after hydration. Primary queue triage is cards at every width, split with a
selected preview at XL. Request photos stay behind existing private routes.

Do not add unavailable settings, notifications or technician pages. Navigation points only
to implemented routes, anchors or query filters. Evaluator membership controls AI navigation.

References researched for patterns, not copied layouts:
- MaintainX work-order views: https://help.getmaintainx.com/view-and-filter-work-orders
- UpKeep mobile filters: https://help.onupkeep.com/en/articles/6578001-how-to-filter-work-orders-on-mobile
- Linear triage: https://linear.app/docs/triage

Adopted patterns: mobile work cards, focused triage, actionable updates, progressive
filters and a small set of primary actions. No features from those products were added
outside MaintSI scope. Color, focus and touch-target decisions aim toward WCAG 2.2 AA;
no accessibility conformance certification or complete assistive-technology audit is claimed.
