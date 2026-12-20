---
name: SiteLedger
description: Construction drawings and ruled ledgers for site, approval and accounts work.
colors:
  nav: "#102a49"
  accent: "#ffb735"
  accent-hover: "#f7a718"
  action-ink: "#142942"
  blue: "#205a91"
  warn: "#9c381d"
  ink: "#132840"
  dim: "#52667a"
  border: "#d8e0e8"
  light: "#e9eff6"
  paper: "#f5f7fa"
  white: "#ffffff"
  selected: "#254466"
  pending: "#795002"
  pending-fill: "#fff1d1"
  received: "#166146"
  received-fill: "#def3ea"
  ordered: "#205785"
  ordered-fill: "#deecfc"
  warn-fill: "#ffebe6"
typography:
  display: {fontFamily: "Manrope, Plex, sans-serif", fontSize: "3.65rem", fontWeight: 650, lineHeight: 1.07, letterSpacing: "-.035em"}
  headline: {fontFamily: "Manrope, Plex, sans-serif", fontSize: "2rem", fontWeight: 800, lineHeight: 1.18, letterSpacing: "-.035em"}
  title: {fontFamily: "Manrope, Plex, sans-serif", fontSize: "1.19rem", fontWeight: 800, lineHeight: 1.18, letterSpacing: "-.035em"}
  subheading: {fontFamily: "Manrope, Plex, sans-serif", fontSize: "1.07rem", fontWeight: 800, lineHeight: 1.18, letterSpacing: "-.035em"}
  body: {fontFamily: "Plex, system-ui, sans-serif", fontSize: "15px", fontWeight: 400, lineHeight: 1.48}
  label: {fontFamily: "Plex, system-ui, sans-serif", fontSize: ".94rem", fontWeight: 600, lineHeight: 1.48}
  detail: {fontFamily: "Plex, system-ui, sans-serif", fontSize: ".86rem", fontWeight: 400, lineHeight: 1.48}
  button: {fontFamily: "Plex, system-ui, sans-serif", fontSize: ".915rem", fontWeight: 600, lineHeight: 1.48}
  status: {fontFamily: "Plex, system-ui, sans-serif", fontSize: ".84rem", fontWeight: 550, lineHeight: 1.48}
rounded:
  badge: "5px"
  control: "7px"
  toast: "8px"
  ledger: "10px"
spacing:
  icon-gap: "8px"
  pair-gap: "12px"
  mobile-gutter: "14px"
  mobile-gap: "16px"
  field-gap: "19px"
  ledger-inset: "21px"
  split-gap: "22px"
  content-gap: "23px"
  field-inset: "26px"
components:
  button-primary: {backgroundColor: "{colors.accent}", textColor: "{colors.action-ink}", rounded: "{rounded.control}", padding: "8px 13px"}
  button-primary-hover: {backgroundColor: "{colors.accent-hover}"}
  button-secondary: {backgroundColor: "{colors.white}", textColor: "{colors.ink}", typography: "{typography.button}", rounded: "{rounded.control}", padding: "8px 13px"}
  button-link: {textColor: "{colors.blue}", typography: "{typography.button}", rounded: "{rounded.control}", padding: "7px"}
  button-icon: {textColor: "{colors.blue}", size: "38px", rounded: "{rounded.control}", padding: "7px"}
  field: {backgroundColor: "{colors.white}", textColor: "{colors.ink}", rounded: "{rounded.control}", padding: "11px 12px"}
  navigation-current: {backgroundColor: "{colors.selected}", textColor: "{colors.white}", rounded: "{rounded.control}", padding: "8px 13px"}
  badge: {backgroundColor: "{colors.light}", textColor: "{colors.ink}", rounded: "{rounded.badge}", typography: "{typography.status}", padding: "4px 8px"}
  badge-pending: {backgroundColor: "{colors.pending-fill}", textColor: "{colors.pending}"}
  badge-received: {backgroundColor: "{colors.received-fill}", textColor: "{colors.received}"}
  badge-ordered: {backgroundColor: "{colors.ordered-fill}", textColor: "{colors.ordered}"}
  badge-overdue: {backgroundColor: "{colors.warn-fill}", textColor: "{colors.warn}"}
  ledger: {backgroundColor: "{colors.white}", textColor: "{colors.ink}", rounded: "{rounded.ledger}"}
  demo-role: {backgroundColor: "{colors.white}", textColor: "{colors.ink}", padding: "13px 0", width: "100%"}
  toast: {backgroundColor: "{colors.nav}", textColor: "{colors.white}", rounded: "{rounded.toast}", padding: "14px 20px"}
---

# SiteLedger design system

## Overview

**Creative North Star — The site ledger**

An amber tower crane and a blue line drawing of exposed floor slabs establish the setting at sign-in. Fine construction lines cross the navy panel. The separate white panel gives the role selector, password field and three demo accounts room to breathe.

Inside the workspace, the same navy anchors navigation. Fine horizontal rules divide the bright work surface into records. Project names lead each row, with locations and references below. Aligned figures make it easy to compare costs across sites.

**Key characteristics**

- A detailed construction drawing at sign-in
- Equal emphasis for all three demo roles
- White ledgers with fine rules and tabular figures
- Amber primary actions and blue utilities

## Colors

Deep navy frames the work, with warm amber for the main action and cool blue for smaller controls.

### Primary

- **Blueprint navy** carries the sign-in drawing, sidebar, loading screen and save confirmation.
- **Crane amber** fills the primary button and marks the logo and current navigation icon. Use the darker hover fill and dark action ink on that button. The crane itself has a slightly lighter stroke (#ffbd48).

### Secondary

- **Drawing blue** identifies text links, utility icons, the caret and checkbox accent.
- **Status colors** pair dark text with a pale fill. Ochre groups Pending, Partial and Requested. Green groups Received, Paid and Accepted. Blue groups Ordered and Open. Rust groups Overdue, Rejected, Declined and error messages.

**The Status Rule.** Write the status inside its badge so a reader can distinguish Paid from Accepted even though they share a color.

### Neutral

- **Ink** carries primary text. **Slate** carries supporting detail, column headings and dates.
- **Paper** surrounds white working areas. Pale blue fills counters and progress tracks. Cool gray rules separate adjacent records.

## Typography

Manrope gives the wordmark and headings a tight, rounded silhouette. IBM Plex Sans, registered as Plex, carries controls and records. Use tabular numerals throughout the workspace so repeated digits occupy equal widths.

### Hierarchy

- **Display** sets the two-line construction heading. It steps down to 3rem and 2.45rem before becoming a compact 1.18rem heading at weight 550 on phones.
- **Headline** names the page or sign-in form. Both shrink to 1.65rem on phones.
- **Title** names a ledger. Mobile captions use the subheading size. Drawer titles use 1.4rem.
- **Body** sets the 15px base. Table values use .96rem and the lead record name uses weight 600.
- **Label and detail** separate field names from input values and supporting information. Table headings use .85rem at weight 550.

**The Record Rule.** Preserve each column name as a data label when rows reflow. Show labels above mobile values and leave the record title and action controls self-explanatory.

## Layout

Sign-in divides the viewport between the drawing and form (54% and 46%). Center the form within a 390px maximum width. Anchor the drawing to the bottom of its panel and limit it to 60% of the panel height.

The fixed sidebar occupies 232px. The white workspace bar is at least 70px tall. Center the content within 1570px, allowing 3.6% side padding. A full-width ledger leads the overview. Two equal columns below hold the role queue and recent activity.

- **At 1150px and below**, stack the lower columns, narrow the sidebar to 210px and use 22px content gutters.
- **At 960px and below**, open navigation over the full-width workspace in a 242px panel.
- **At 740px and below**, move the drawing to the right of a 140px header. Stack the page title and actions. Use two columns inside each record, with the first and last cells spanning both. Keep the open control at the upper right when present.

## Elevation & Depth

Thin borders and pale header bands separate ledgers from paper. The open drawer and mobile menu dim the workspace with a translucent navy backdrop (#081b3180).

**Shadow vocabulary**

- The save confirmation floats above the page with a single soft shadow (`0 6px 18px #102a4920`).

## Shapes

Ledger corners clip their contents. Controls have a smaller radius, with tighter corners for counts and badges. Rows meet along straight 1px rules. The angular amber mark echoes the exposed floors in the illustration. Interface icons use 18px outlines with a stroke width of 1.8.

## Components

### Buttons

The strongest button names the next action. Use a minimum height of 42px and weight 650 for the amber primary, increasing to 48px for sign-in. The white secondary has a 38px minimum. Blue links and square icon controls use transparent backgrounds at rest.

Secondary and utility controls gain a pale blue fill and darker edge on hover. Enabled buttons shift down 1px on press. Disabled buttons use 55% opacity. Keyboard focus uses a 3px blue outline (#377eb9) with a 3px offset, switching to amber in the sidebar. Color transitions take 160ms.

### Demo roles

Every role gets an equally wide ruled row with a blue occupational icon, bold name and trailing diagonal arrow. Keep Business owner, Site engineer and Accounts together. Disable the rows while signing in.

### Inputs

A persistent label sits 6px above the white field. Use a 1px blue-gray edge (#b9c6d3), at least 44px of height and 16px type on phones. Reserve 50px at the right of the password field for the visibility toggle. Show errors in a rust alert with 12px padding.

### Navigation

The current destination pairs a lighter navy fill with white text and an amber icon. Rows are at least 45px high with 5px between them. Hover changes the highlight to #28496b. Keep counts at the trailing edge and the signed-in role at the foot of the sidebar.

### Ledgers and badges

A caption groups the section name, count and optional utility. Align its outer edges with the first and last table cells. Rows lighten on hover (#fbfcfe). Place supporting detail 3px below the main value. A status badge sits beside its record and a progress bar travels with its percentage.

### Drawers and confirmations

The full-height form opens from the right up to 530px wide. A sticky footer keeps Cancel and the primary action within reach. With motion enabled, the panel enters over 200ms from 24px to the right. A navy confirmation with an amber check appears 24px above the lower edge.

## Do's and Don'ts

### Do

- **Do** give all three demo roles the same row height, type and icon treatment.
- **Do** keep the selected project in the workspace bar and the current role in navigation.
- **Do** retain separate Spent and Committed values when the ledger reflows.

### Don't

- **Don't** place the crane or grid behind form labels or ledger values.
- **Don't** use amber primary styling for export links or row-opening arrows.
- **Don't** rely on a color alone to communicate status or completion.
