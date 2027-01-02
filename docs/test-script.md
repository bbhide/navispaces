# NaviSpaces test script

For the client's team. You do not need any technical knowledge.

Do the steps on the **test site** (staging), never on the live site. Tick **Pass** or **Fail** for each step. If a
step fails, write it in "Faults found" at the end.

## Before you start

Ask the developer for these. Do not begin without them.

| Need | Write it here |
|---|---|
| Test site address | |
| Your Cloudflare sign-in email (the test site asks for it first) | |
| Test mobile number A, added to the test list | |
| Test mobile number B, added to the test list | |
| Staff sign-in (your work email) with the role `admin` | |
| Staff sign-in with the role `sales` | |
| Staff sign-in with the role `data` | |

Good to know:

- All projects, prices and registration numbers on the test site are invented. A banner at the top says so.
- No SMS is sent. The sign-in code is shown in the sign-in box, after "Demo mode: no SMS is sent yet. Your code is".
  Only numbers on the test list work. Use your own team's numbers, never a customer's.
- One number can ask for 5 codes in an hour (10 in a day). Wait 30 seconds between two codes for the same number,
  or you will see "A code was just sent."
- After a change in the admin panel, reload the public page. If it looks old, wait a minute and reload.
- Try the site on a mobile phone as well as a computer. On a phone, the links at the top are behind the button with
  three lines (called "Menu").
- A staff sign-in is a work email and its password. To test another role, use another email, or a private window.

## 1. Finding a project

| # | What to do | What you should see | Pass / Fail |
|---|---|---|---|
| 1.1 | Open the test site. | A heading "New flats in Panvel, Kharghar and Ulwe", a list of projects, and a map with price labels. A button on the map: "Flat map" or "See towers in 3D". | |
| 1.2 | Press that button twice. | The map changes between flat and 3D, and back. The button's words change each time. | |
| 1.3 | Type `Karnala` in "Project or builder name". | Only Karnala Heights is listed. The map goes to it. | |
| 1.4 | Clear the box. Choose "2 BHK" under "Bedrooms". | The count of projects changes. Every project shown has 2 BHK. | |
| 1.5 | Choose "Up to ₹75 L" under "Budget". | The list and map show fewer projects. | |
| 1.6 | Choose "Ready to move" under "Possession". | Only ready projects, or "No project matches all of these." with a button "Clear bedrooms, budget and possession". | |
| 1.7 | Clear the filters. Press the "Panvel" button above them (beside "All", "Kharghar" and "Ulwe"). If there are more than four areas, this is a list called "Area" instead. | Only Panvel projects. | |
| 1.8 | Press a price label on the map. | The matching card is highlighted. | |
| 1.9 | Press "Panvel" in the menu at the top. | A page "New projects in Panvel" with a short summary, links to narrow down, a map and a list. | |
| 1.10 | Press one of the links under the summary, for example "2 BHK flats". | The heading changes and only matching projects show. | |
| 1.11 | On a phone, on the home page, press the button "Show list (...)" and then "Show map". | The screen switches between the list and the map. | |

## 2. A project page

| # | What to do | What you should see | Pass / Fail |
|---|---|---|---|
| 2.1 | Open Karnala Heights from the list. | Name, developer, area, price range, a MahaRERA registration number, status, possession, rate and nearest station. A "Sample project" tag. | |
| 2.2 | Press "Work out the all-in cost". | The page moves to "What you will actually pay". | |
| 2.3 | Under "Choose a flat", pick a different flat. | The lines and the "All-in cost" total change. | |
| 2.4 | Move the floor slider up. | "Floor ... of ..." changes. The total rises if this project charges floor rise. | |
| 2.5 | Untick "Add one covered parking space", then tick "Registered in a woman's name". | The total goes down both times. | |
| 2.6 | Tick "I am buying to rent it out" (if shown). | Expected rent, gross yield and maintenance a month. | |
| 2.7 | Add up the lines yourself. | They agree with the total shown. | |
| 2.8 | Look at "Price per sq ft over time". | A chart with the project line and the area's line, and "Sample figures, not real prices." | |
| 2.9 | Look at "What is nearby" and "Major connectivity". | Stations, schools, hospitals, links, road times to Mumbai and train steps. | |
| 2.10 | Open Sahyadri Greens. Look at "Explore the building". Press "Floor", "Top view", and "+". | The model changes floor and view. | |
| 2.11 | Look at "MahaRERA registration". | A QR code and "Placeholder number for a sample project. The code opens MahaRERA's home page." | |
| 2.12 | Read "Questions buyers ask". | Answers that agree with the facts higher up the page. | |

## 3. Compare and the calculator

| # | What to do | What you should see | Pass / Fail |
|---|---|---|---|
| 3.1 | On the home page, tick "Compare" on two projects. | A bar at the bottom with both names, "Clear" and "Compare these two". | |
| 3.2 | Press "Compare these two". | A page "Compare projects" with the two side by side. | |
| 3.3 | Press "Clear" on the bar, then "Compare" in the menu at the top. Choose three under "First project", "Second project" and "Third project, if you like", and press "Compare". | All three side by side. | |
| 3.4 | Tick "Compare" on a project in the list again, then press "Clear" on the bar. | The bar disappears. | |
| 3.5 | Add `/navi-mumbai` to the site address. Under "Comparisons" (if shown), open one. | Two areas or two projects compared in a table. | |
| 3.6 | Open `/tools/stamp-duty-calculator-maharashtra` (add it after the site address). Type `10000000` in "Agreement value (₹)", leave "Stage" at "Under construction" and the woman box empty. | Stamp duty ₹7,00,000, registration ₹30,000, GST ₹5,00,000, total ₹12,30,000. | |
| 3.7 | Change "Stage" to "Ready to move". | GST becomes ₹0. The total goes down to ₹7,30,000. | |
| 3.8 | Read the note about rates. | "The tax and duty rates below are defaults for Navi Mumbai and are still to be confirmed." | |

## 4. Signing in and consent

Use test number A.

| # | What to do | What you should see | Pass / Fail |
|---|---|---|---|
| 4.1 | Press "Sign in". | A box "Sign in with your mobile number" with two choices, both empty ("Call or WhatsApp me about projects I view." and "Send me price and possession alerts."), a "Privacy notice" link, "Not now" and "Send code". | |
| 4.2 | Type `12345` and press "Send code". | "Enter a 10-digit Indian mobile number." | |
| 4.3 | Type a real-looking number that is **not** on the test list and press "Send code". | "Sign-in by SMS is not switched on yet." | |
| 4.4 | Type test number A, tick the first box only, and press "Send code". | "Enter the 6-digit code", and the code after "Demo mode: no SMS is sent yet. Your code is". | |
| 4.5 | Type a wrong code and press "Verify and continue". | "That code does not match. Check it and try again." | |
| 4.6 | Type the right code and press "Verify and continue". | The box closes. Your number, partly hidden (like `98xxxxxx10`), is at the top. | |
| 4.7 | Press your number. | "How we may contact you", two boxes matching what you chose, "Sign out" and "Delete my data". | |
| 4.8 | Press "Sign out". | "Sign in" is back. | |
| 4.9 | With test number B: ask for a code, then type a wrong code five times. | "Too many wrong tries. Wait 15 minutes, then ask for a new code." | |

## 5. Saved list, cost sheet and alerts

| # | What to do | What you should see | Pass / Fail |
|---|---|---|---|
| 5.1 | Signed out, press "Save" on a project. | The sign-in box, saying "Saving a project needs a verified number." | |
| 5.2 | Sign in with number A, ticking "Send me price and possession alerts." (If it says a code was just sent, wait 30 seconds.) | The button reads "Saved". The menu reads "Saved (1)". | |
| 5.3 | Press "Saved (1)" in the menu. | A page "Saved projects" with your project, "No price or possession change since you saved it.", and the alerts box ticked. | |
| 5.4 | Untick the alerts box, reload, then tick it again. | It stays as you left it. The line under it starts "Alerts are off." or "Alerts are on." | |
| 5.5 | Save Karnala Heights too. Ask someone to change its price (step 8.4). Then reload "Saved". | "Changed since you saved it", with the old and new figures. | |
| 5.6 | On a project page, press "Get this cost sheet". | A printable sheet for the flat and floor you chose, with "Print or save as PDF". | |
| 5.7 | Go back to "Saved" and press "Remove" on one project. | The project goes from the list. | |
| 5.8 | Save two projects that show prices. On "Saved", press "Compare two of these". | The two side by side. | |

No WhatsApp message will arrive on the test site. The WhatsApp provider is not set up yet.

## 6. Asking for a call back

Sign out first.

| # | What to do | What you should see | Pass / Fail |
|---|---|---|---|
| 6.1 | On a project page press "Request a call back" (near the bottom). | The sign-in box, saying "A call back needs a verified number." | |
| 6.2 | Type number A, tick "Call or WhatsApp me about projects I view.", and sign in. | "Call back requested. We will ring the number you signed in with." | |
| 6.3 | Press "Chat on WhatsApp". | "WhatsApp request sent. We will message the number you signed in with." WhatsApp does not open yet: the sales number is not set. | |
| 6.4 | Ask the person on the sales desk to find your lead (step 7.2). | Your lead has the tag "Call back". | |

## 7. The sales desk

Open the test site address with `/desk` at the end.

### As `sales`

| # | What to do | What you should see | Pass / Fail |
|---|---|---|---|
| 7.1 | Sign in to Cloudflare as `sales` and open `/desk`. | "Sales desk", a count of leads and "Updates every 15 seconds". Press your name at the top right: "Signed in as" your name, and "Sign out". | |
| 7.2 | Find the lead you made in section 6. | Number partly hidden, a score, the tag "Call back", "Can contact". | |
| 7.3 | Press the lead. | "Why this score", and "What they did, newest first". | |
| 7.4 | Press "Show the number". | The full number, with "Call" and "WhatsApp" buttons. The "Call back" tag goes within 15 seconds: opening the number counts as answering. | |
| 7.5 | Change "Status" to "Contacted" and "Owner" to yourself. | The list shows the new status and owner. | |
| 7.6 | Type in "Add a note" and press "Save note". | The note appears with your name and the time. There is no way to edit or remove it. | |
| 7.7 | Filter by "Status" and by "Owner". Then type the last 4 digits of the number in "Last digits or project name" and press "Search". | The list shows only matching leads. | |
| 7.7a | In a private window that is signed in, open Karnala Heights and scroll through it for three minutes. Move the floor slider, then press "Neighbourhood" on the map. Close the tab. On the desk, open that lead. | "Interest by project" has Karnala Heights with about 3 minutes, and "cost calculator" and "nearby places" under "Tools used". The list says "Most interested in: Karnala Heights". | |
| 7.7b | Look at "Why this score" and "What they did, newest first" for that lead. | Reasons like "Read Karnala Heights for 3 minutes" and "Used 2 tools". One line for the reading and one for the tools, not many. | |
| 7.7c | Open a project page and leave it alone for five minutes without touching anything. Look at the lead again. | At most about a minute was added for that project. | |
| 7.8 | Keep the desk open. On another phone or a private window, sign in with number B (with the first box **not** ticked). | The new lead appears within about 15 seconds with the tag "New". | |
| 7.9 | Press that new lead. | "Do not contact. They did not agree to calls or WhatsApp." There is no "Show the number" button. | |
| 7.10 | Look for an export button. | There is none for `sales`. | |
| 7.11 | Open `/admin`. | "Your role does not allow this." | |

### Leads in TeleCRM (`sales`, only once the sync is switched on)

| # | What to do | What you should see | Pass / Fail |
|---|---|---|---|
| 7.T1 | As buyer A, tick the first box and press "Request a call back" on a project. Open the lead on the desk, wait four minutes and open it again. | First "Waiting to send", then "Sent to TeleCRM" with the time. In TeleCRM, one lead with that number, the score, the project and "call back requested" ticked. | |
| 7.T2 | As buyer A, untick "Call or WhatsApp me about projects I view." Wait four minutes. | The desk says "TeleCRM told not to contact them". In TeleCRM the same lead has "do not contact" ticked. There is no second lead. | |
| 7.T3 | Open a lead that never agreed to contact. | "Not sent: do not contact". It is not in TeleCRM. | |

### The seven-day rule (`sales`, with number B)

Sales may contact a buyer only for seven days after the buyer last asked. You do not need to wait seven days to see
it: agreeing to contact is not the same as asking.

| # | What to do | What you should see | Pass / Fail |
|---|---|---|---|
| 7.12 | As buyer B, press your number at the top and tick "Call or WhatsApp me about projects I view." Then look at B's lead on the desk. | "Wait for a new enquiry. The seven-day window after their last one has closed." No "Show the number" button. | |
| 7.13 | As buyer B, press "Request a call back" on a project. Look at the desk again. | Within 15 seconds: "Can contact", the tag "Call back" and the button "Show the number". | |
| 7.14 | Leave that call back unanswered. | The tag "Call back" stays on the lead until someone opens the number, changes the status or adds a note. | |

Nobody is emailed about an unanswered call back on the test site: the email provider is not set up, so the reminder to
the admins after 30 working minutes (10:00 to 19:00 India time) cannot be tested yet.

### As `admin`

| # | What to do | What you should see | Pass / Fail |
|---|---|---|---|
| 7.15 | Open `/desk` and press "Export these leads (CSV)". | A file downloads. Numbers in it are partly hidden. | |

### As `data`

| # | What to do | What you should see | Pass / Fail |
|---|---|---|---|
| 7.16 | Open `/desk`. | "Your role does not allow this." | |
| 7.17 | Open `/admin`. | The dashboard, with a menu down the side that has no "Staff", "Activity" or "Sales desk". | |

If some leads carry a "Sample lead" or "Sample" tag, they are invented and have no number to show.

## 8. The admin panel

Open `/admin`. Use the `data` sign-in unless a step says `admin`.

### Projects and prices

| # | What to do | What you should see | Pass / Fail |
|---|---|---|---|
| 8.1 | Under "Projects", press "Add a project". Type Name `Test Towers`, "Developer, as buyers know it" `Test Developer`, choose Area "Panvel". Press "Add project". | The edit page. Tags "Not public" and "Held", and a box "Before this can be published" listing what is missing, each with a link to the tab where it is fixed. | |
| 8.2 | Press "Publish". | "This project cannot be published yet.", with the reasons. | |
| 8.3 | Search the public site for `Test Towers`. Then open `/projects/test-towers-panvel`. | Not in the list. The address shows "That page does not exist". | |
| 8.28 | On the same project, in the "Overview" tab under "Tier", choose "Full: prices and cost sheet" and press "Change tier". | The box now also asks for the cost sheet: for example "The cost sheet is not complete: enter floors." and "There are no flats: enter at least one, with its carpet area and price." | |
| 8.4 | Open Karnala Heights in the admin, then the tab "Flats and prices". Under "Record a price change", type a higher "New rate, rupees per sq ft of carpet", a "Source", and higher flat prices. Press "Record price". | "Price recorded." Open "Price history": the new row is there. | |
| 8.5 | Press "See the public page". | The new rate and prices, and a new point on the chart. | |
| 8.6 | Back on the same tab of the admin page, press "Checked today, no change". | "Marked as checked today." | |
| 8.7 | In the tab "Facts", change "Homes" and press "Save facts". | "Saved." The public page shows the new figure. | |
| 8.8 | In the tab "Flats and prices", under "Flats", press "Add a flat", fill in BHK, "Carpet, sq ft" and "Price, rupees", and press "Save flats". | "Saved." The flat shows on the public page under "Choose a flat". | |
| 8.29 | Press "Unpublish" and confirm. Open the public page. Then press "Publish". | First "That page does not exist". After "Publish" the page is back. | |
| 8.34 | Open "Projects". Choose an area under "Area", then press a heading such as "Last checked". | The list narrows and is put in order. "Area: ..." shows above the list, with a cross to take it off. The line under the list says, for example, "1 to 50 of 120". | |
| 8.35 | Tick three projects, one of them not complete (such as Test Towers). Press "Publish" in the bar at the foot of the screen, and confirm. | The complete ones are published. A box says which one was left as it was, and why, and it stays ticked. Press "Clear". | |
| 8.36 | Tick the box at the top of the list, then press "Choose all ... that match". Press "Export CSV". | A file with every project that matches, and what blocks each one. | |

### Spreadsheet

| # | What to do | What you should see | Pass / Fail |
|---|---|---|---|
| 8.9 | Open "Spreadsheet" and press "Download the template". | A file with the column names. | |
| 8.10 | Add one row: `maharera_no` `P52000099999`, `name` `Sheet Test`, `developer` `Test Developer`, `area` `Panvel`. Save as CSV, choose it under "CSV or .xlsx file", press "Preview". | "1 to add, 0 to change, 0 with no change, 0 with errors." and "Nothing has been saved yet." | |
| 8.11 | Press "Apply 1 row". | "Applied. The catalogue is up to date." The project is in "Projects" as Held. | |
| 8.12 | Upload a row with `slug` `karnala-heights-panvel` and `towers` `abc`. Press "Preview". | The row is marked "Error", a line says to correct it, and there is no Apply button. | |

### Pictures

| # | What to do | What you should see | Pass / Fail |
|---|---|---|---|
| 8.13 | On Karnala Heights, in the tab "Pictures" under "Add a picture", choose your own JPEG in "File", fill in "What it shows", leave the three permission boxes empty, press "Upload". | "Uploaded." The picture is marked "Hidden: no permission on file". It is not on the public page. | |
| 8.14 | Press "Edit" under it, fill "Permission given by", "Date of the permission" and "Reference", press "Save picture". | "Can be shown". The public page has a "Pictures" section with it. | |
| 8.15 | Press "Edit", tick "Permission has been withdrawn. Hide this picture." and press "Save picture". | "Hidden: no permission on file". The picture leaves the public page. | |
| 8.30 | Press "Edit", then "Delete picture", and confirm. | The picture is gone. | |

### Import from RERA Inspector

Do this only if the developer has placed a test extract on the test site. Do it before the next part: the dots on the
area maps and the projects in "Position review" come from the import.

| # | What to do | What you should see | Pass / Fail |
|---|---|---|---|
| 8.23 | Open "Imports" and press "Dry run". | A run marked "Finished (dry run, nothing kept)" with counts. | |
| 8.24 | Press "Run import" and confirm. | A run marked "Finished". New projects are Held or Register, and none is public. | |
| 8.25 | Open Karnala Heights in the admin. | Your changes from 8.4 to 8.8 are still there. | |
| 8.31 | Ask the developer to replace the extract with a much smaller one (more than a tenth fewer registrations). Press "Run import". | The run is marked "Refused", saying how many registrations it has and had. An `admin` also sees a button "Accept the fall to ... and import". A `data` person does not. | |

### Area outlines and positions

A moved or imported pin outside the outline of its area is taken out of the area, and the project then leaves the
public site. Draw outlines generously, around every dot of the area, and on the test site only. One area can cover
60 sq km at most. The outline's size is shown as you draw it. If it is larger than that, "Save and confirm" stays grey
and a message beside it says why: zoom in and draw it again.

| # | What to do | What you should see | Pass / Fail |
|---|---|---|---|
| 8.16 | Open "Areas", then "Kharghar". If an outline is already drawn, press "Clear". Zoom in, then click the map to add at least four points around the dots of the area. | "... of at least 4 points." while you start, then "About ... sq km." and "... imported positions inside." | |
| 8.17 | Press "Undo", then add the point again. Press "Save and confirm". | "Saved and confirmed." and "... positions in Kharghar are now trusted." (0 if there was no import). | |
| 8.18 | Open "Areas", press "Add an area", give a "Name", click the map for its centre, press "Add area". | The new area opens, marked "Not public", with "No outline yet." | |
| 8.19 | Open Karnala Heights (Panvel, which you have not outlined). In the tab "Position", drag the pin a little, tick "Position checked...", press "Save position". | "Saved." and "Checked by" your email and the time. The project stays in Panvel. | |
| 8.33 | After 8.17, open a public project in Kharghar. In the tab "Position", drag the pin far outside the outline, tick "Position checked...", press "Save position". Do not confirm. | "This pin is outside the outline of Kharghar. Move the pin, or change the area first." A note that a project with no area is not shown to the public, and a button "Save anyway and move it to ...". Nothing is saved. | |
| 8.20 | Open "Position review". Look at "Not trusted", "Trusted, to accept", "Accepted" and "Rejected". | Each shows a count. Projects have a reason and a map. A tab with nothing says "Nothing here." | |
| 8.22 | If "Ready to accept together" is shown (after 8.24 and 8.17): open "... trusted positions in Kharghar", check some pins, press "Accept ... trusted positions in Kharghar" and confirm. | They move to "Accepted". | |
| 8.21 | After the import: under "Not trusted", choose a project and press "Accept this position" (click the map first if it has no pin). Choose another with a pin and press "Reject the pin". | "Accepted." and "Rejected." The counts change. | |

### Staff and activity (`admin`)

| # | What to do | What you should see | Pass / Fail |
|---|---|---|---|
| 8.26 | Open "Staff". Under "Add a person", fill in "Name", "Work email" (a test one) and "Role", press "Add". Then press "Switch off" for them and confirm. | "Added." and "On", then "Off". | |
| 8.32 | Change another person's "Role" and press "Change". (You cannot change your own.) | "Saved." When that person reloads, they see only what the new role allows. | |
| 8.27 | Open "Activity". | Your changes and number views, with who and when. No full phone number. | |
| 8.37 | Under "From" and "To", choose today and press "Apply". | Only what was done today. | |

## 9. Privacy

| # | What to do | What you should see | Pass / Fail |
|---|---|---|---|
| 9.1 | Open the sign-in box and press "Privacy notice". | It opens in a new tab. It is marked as a draft, and the company name and grievance contact say "to be confirmed". | |
| 9.2 | Sign in with number A and press your number. | Your two choices, as you left them. | |
| 9.3 | Untick "Call or WhatsApp me about projects I view." | Saved at once. On the desk, your lead says "Do not contact". | |
| 9.4 | Press "Delete my data", then "Yes, delete everything". | You are signed out. | |
| 9.5 | Look for your lead on the desk (reload). | It is gone. | |
| 9.6 | Sign in again with the same number. | Both choices are empty and the saved list is empty. | |

## 10. Other public pages

Add each address after the site address.

| # | What to do | What you should see | Pass / Fail |
|---|---|---|---|
| 10.1 | Open `/navi-mumbai`. | "Property in Navi Mumbai", a table of areas, and links under "Tools and data". | |
| 10.2 | Press "Panvel property rates" in the table. | "Panvel property rates", with asking rates and sample figures. | |
| 10.3 | On `/navi-mumbai`, under "Near a station" (if shown), open one. | "Flats near ... station" with a table of projects. | |
| 10.4 | On `/navi-mumbai`, under "By developer" (if shown), open one. | "... projects in Navi Mumbai" with status and possession. | |
| 10.5 | Open `/method`, `/data`, `/about`, `/terms` and `/privacy`. | Each opens with a heading and readable text. Nothing overlaps. | |
| 10.6 | Open `/projects/no-such-project`. | "That page does not exist" and a button "Go to the map". | |

## 11. On a phone

| # | What to do | What you should see | Pass / Fail |
|---|---|---|---|
| 11.1 | Press the three-lines button at the top. | Links: "Map", "Panvel", "Kharghar", "Ulwe", "Compare", "Saved". | |
| 11.2 | Tap somewhere else on the page. Open it again and press "Kharghar". | The menu closes each time. The second time the Kharghar page opens. | |
| 11.3 | Open a project page, the saved list and `/compare`. | Nothing is cut off. You do not have to scroll sideways, except inside a wide table. | |

## 12. Keyboard only

On a computer, do not touch the mouse. Use Tab, Shift+Tab, Space, Enter and Escape.

| # | What to do | What you should see | Pass / Fail |
|---|---|---|---|
| 12.1 | Signed out, open the site and press Tab once. | A link "Skip to main content" appears. Press Enter: you are past the top bar. | |
| 12.2 | Reload, Tab to "Sign in" and press Enter. | The sign-in box opens with the cursor in "Mobile number". | |
| 12.3 | Press Tab several times. | The cursor goes round inside the box and never goes behind it. | |
| 12.4 | Press Escape. | The box closes and the cursor is back on "Sign in". | |
| 12.5 | Open it again. Type number A, press Enter, type the code, press Enter. | You are signed in. | |

## Faults found

Write one row for each fault. A photo or screenshot helps.

| # | Step number | What happened | Phone or computer, and browser | Your name | Date |
|---|---|---|---|---|---|
| | | | | | |
| | | | | | |
| | | | | | |

Send this list to: **[fault contact to be confirmed]**. See `HANDOVER.md`.
