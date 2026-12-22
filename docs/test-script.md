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
| A mobile number that has been added to the test list | |
| Staff sign-in with the role `admin` | |
| Staff sign-in with the role `sales` | |
| Staff sign-in with the role `data` | |

Good to know:

- All projects, prices and registration numbers on the test site are invented. A banner at the top says so.
- No SMS is sent. The sign-in code is shown on the screen, after "Demo mode". Only numbers on the test list work.
- You can ask for 5 codes in an hour for one number, with 30 seconds between them.
- After a change in the admin panel, reload the public page. If it looks old, wait a minute and reload.
- Try the site on a mobile phone as well as a computer.

## 1. Finding a project

| # | What to do | What you should see | Pass / Fail |
|---|---|---|---|
| 1.1 | Open the test site. | A list of projects and a map with price labels. A button "Flat map" on the map. | |
| 1.2 | Press "Flat map", then "See towers in 3D". | The map turns flat, then 3D again. | |
| 1.3 | Type `Karnala` in "Project or builder name". | Only Karnala Heights is listed. The map goes to it. | |
| 1.4 | Clear the box. Choose "2 BHK" under "Bedrooms". | The count of projects changes. Every project shown has 2 BHK. | |
| 1.5 | Choose "Up to ₹75 L" under "Budget". | The list and map show fewer projects. | |
| 1.6 | Choose "Ready to move" under "Possession". | Only ready projects, or "No project matches all of these." with a button to clear. | |
| 1.7 | Press the "Panvel" button above the filters (clear other filters first). | Only Panvel projects. | |
| 1.8 | Press a price label on the map. | The matching card is highlighted. | |
| 1.9 | Press "Panvel" in the menu at the top. | A page "New projects in Panvel" with a short summary, links to narrow down, a map and a list. | |
| 1.10 | Press one of the links under the summary, for example "2 BHK flats". | The heading changes and only matching projects show. | |
| 1.11 | On a phone, press "Show list" and then "Show map". | The screen switches between the list and the map. | |

## 2. A project page

| # | What to do | What you should see | Pass / Fail |
|---|---|---|---|
| 2.1 | Open Karnala Heights from the list. | Name, developer, area, a MahaRERA number marked as a placeholder, status, possession, rate and nearest station. | |
| 2.2 | Press "Work out the all-in cost". | The page moves to "What you will actually pay". | |
| 2.3 | Choose a different flat. | Every line and the "All-in cost" total change. | |
| 2.4 | Move the floor slider up. | "Floor ... of ..." changes. The total rises if this project charges floor rise. | |
| 2.5 | Untick "Add one covered parking space", then tick "Registered in a woman's name". | The total goes down both times. | |
| 2.6 | Tick "I am buying to rent it out" (if shown). | Expected rent, gross yield and maintenance a month. | |
| 2.7 | Add up two or three lines yourself. | They agree with the total shown. | |
| 2.8 | Look at "Price per sq ft over time". | A chart with the project line and the area's line, labelled as sample figures. | |
| 2.9 | Look at "What is nearby" and "Major connectivity". | Stations, schools, hospitals, links, road times to Mumbai and train steps. | |
| 2.10 | Look at "Explore the building" (if shown). Press "Floor", "Top view", and "+". | The model changes floor and view. | |
| 2.11 | Look at "MahaRERA registration". | A QR code and a note that the number is a placeholder. | |
| 2.12 | Read "Questions buyers ask". | Answers that agree with the facts higher up the page. | |

## 3. Compare and the calculator

| # | What to do | What you should see | Pass / Fail |
|---|---|---|---|
| 3.1 | In the project list, tick "Compare" on two projects. | A bar at the bottom with both names and "Compare these two". | |
| 3.2 | Press "Compare these two". | The two projects side by side. | |
| 3.3 | Press "Compare" in the menu. Choose three projects and press "Compare". | All three side by side. | |
| 3.4 | Go back and press "Clear" on the bar. | The bar disappears. | |
| 3.5 | Add `/navi-mumbai` to the site address. Under "Comparisons" (if shown), open one. | Two areas or two projects compared in a table. | |
| 3.6 | Open `/tools/stamp-duty-calculator-maharashtra` (add it after the site address). Type `10000000`, stage "Under construction", woman box empty. | Stamp duty ₹7,00,000, registration ₹30,000, GST ₹5,00,000, total ₹12,30,000. | |
| 3.7 | Change "Stage" to "Ready to move". | No GST. The total goes down. | |
| 3.8 | Read the note about rates. | It says the rates are still to be confirmed. | |

## 4. Signing in and consent

Use your test number.

| # | What to do | What you should see | Pass / Fail |
|---|---|---|---|
| 4.1 | Press "Sign in". | A box "Sign in with your mobile number" with two choices, both empty, and a "Privacy notice" link. | |
| 4.2 | Type `12345` and press "Send code". | "Enter a 10-digit Indian mobile number." | |
| 4.3 | Type a number that is **not** on the test list and press "Send code". | "Sign-in by SMS is not switched on yet." | |
| 4.4 | Type your test number and press "Send code". | "Enter the 6-digit code", and the code shown after "Demo mode". | |
| 4.5 | Type a wrong code and press "Verify and continue". | A message that the code is wrong. | |
| 4.6 | Type the right code. | The box closes. Your number, partly hidden, is at the top. | |
| 4.7 | Press your number. | "How we may contact you", two boxes matching what you chose, "Sign out" and "Delete my data". | |
| 4.8 | Press "Sign out". | "Sign in" is back. | |
| 4.9 | Only if you have a second test number: type a wrong code five times. | A message to wait 15 minutes. | |

## 5. Saved list, cost sheet and alerts

| # | What to do | What you should see | Pass / Fail |
|---|---|---|---|
| 5.1 | Signed out, press "Save" on a project. | The sign-in box, saying saving a project needs a verified number. | |
| 5.2 | Sign in, ticking "Send me price and possession alerts." | The button reads "Saved". The menu reads "Saved (1)". | |
| 5.3 | Press "Saved" in the menu. | Your project, "No price or possession change since you saved it.", and the alerts box ticked. | |
| 5.4 | Untick the alerts box, reload, then tick it again. | The box stays as you left it, and the line under it says alerts are off or on. | |
| 5.5 | Save Karnala Heights too. Ask someone to change its price (step 8.4). Then reload "Saved". | "Changed since you saved it", with the old and new figures. | |
| 5.6 | On a project page, press "Get this cost sheet". | A printable sheet for the flat and floor you chose, with "Print or save as PDF". | |
| 5.7 | Press "Remove" on the saved list. | The project goes from the list. | |

No WhatsApp message will arrive on the test site. The WhatsApp provider is not set up yet.

## 6. Asking for a call back

| # | What to do | What you should see | Pass / Fail |
|---|---|---|---|
| 6.1 | Signed out, on a project page press "Request a call back". | The sign-in box. Tick "Call or WhatsApp me about projects I view." | |
| 6.2 | Sign in. | "Call back requested. We will ring the number you signed in with." | |
| 6.3 | Press "Chat on WhatsApp". | "WhatsApp request sent." WhatsApp does not open yet: the sales number is not set. | |
| 6.4 | Ask the person on the sales desk to find your lead (step 7.2). | Your lead has the tag "Call back". | |

## 7. The sales desk

Open the test site address with `/desk` at the end.

### As `sales`

| # | What to do | What you should see | Pass / Fail |
|---|---|---|---|
| 7.1 | Sign in and open `/desk`. | "Sales desk", a count of leads, and "Updates every 15 seconds". Your name is shown. | |
| 7.2 | Find the lead you made in section 6. | Number partly hidden, a score, the tag "Call back", "Can contact". | |
| 7.3 | Press the lead. | What they did, newest first, and "Why this score". | |
| 7.4 | Press "Show the number". | The full number, with "Call" and "WhatsApp" buttons. | |
| 7.5 | Change "Status" to "Contacted" and "Owner" to yourself. | The list shows the new status and owner. | |
| 7.6 | Type a note and press "Save note". | The note appears with your name and time. It cannot be edited or removed. | |
| 7.7 | Filter by "Status" and by "Owner". Search the last 4 digits of the number. | The list shows only matching leads. | |
| 7.8 | Keep the desk open. Sign in on another phone or browser and request a call back. | The new lead appears within about 15 seconds with the tag "New". | |
| 7.9 | Open a lead that did not agree to calls (sign in without ticking the box). | "Do not contact". No "Show the number" button. | |
| 7.10 | Look for an export button. | There is none for `sales`. | |
| 7.11 | Open `/admin`. | "Your role does not allow this." | |

### As `admin`

| # | What to do | What you should see | Pass / Fail |
|---|---|---|---|
| 7.12 | Open `/desk` and press "Export these leads (CSV)". | A file downloads. Numbers in it are partly hidden. | |

### As `data`

| # | What to do | What you should see | Pass / Fail |
|---|---|---|---|
| 7.13 | Open `/desk`. | "Your role does not allow this." | |
| 7.14 | Open `/admin`. | The admin panel, without "Staff", "Activity" or "Sales desk" in its menu. | |

If some leads carry a "Sample" tag, they are invented and have no number to show.

## 8. The admin panel

Open `/admin`. Use the `data` sign-in unless a step says `admin`.

### Projects and prices

| # | What to do | What you should see | Pass / Fail |
|---|---|---|---|
| 8.1 | Under "Projects", press "Add a project". Name `Test Towers`, developer `Test Developer`, area Panvel. Press "Add project". | The edit page. Tags "Not public" and "Held", with a list of what must be put right. | |
| 8.2 | Press "Publish". | It is refused, with reasons. | |
| 8.3 | Search the public site for `Test Towers`. | Not found. | |
| 8.4 | Open Karnala Heights in the admin. Under "Record a price change", type a higher "New rate", a "Source", and higher flat prices. Press "Record price". | "Price recorded." The new row is in "Price history". | |
| 8.5 | Open its public page. | The new rate and prices, and a new point on the chart. | |
| 8.6 | Press "Checked today, no change". | "Marked as checked today." | |
| 8.7 | Under "Facts", change "Homes" and press "Save facts". | "Saved." The public page shows the new figure. | |
| 8.8 | Under "Flats", press "Add a flat", fill it in and press "Save flats". | The flat shows on the public page. | |

### Spreadsheet

| # | What to do | What you should see | Pass / Fail |
|---|---|---|---|
| 8.9 | Open "Spreadsheet" and press "Download the template". | A file with the column names. | |
| 8.10 | Add one row: `maharera_no` `P52000099999`, `name` `Sheet Test`, `developer` `Test Developer`, `area` `Panvel`. Save as CSV, choose it, press "Preview". | "1 to add". Nothing is saved yet. | |
| 8.11 | Press "Apply 1 row". | "Applied." The project is in the list as Held. | |
| 8.12 | Upload a row with `towers` set to `abc` for an existing project. | The row is marked "Error" and there is no Apply button. | |

### Pictures

| # | What to do | What you should see | Pass / Fail |
|---|---|---|---|
| 8.13 | On Karnala Heights, under "Pictures", choose your own JPEG, write "What it shows", leave permission empty, press "Upload". | "Hidden: no permission on file". Not on the public page. | |
| 8.14 | Press "Edit", fill the three permission boxes, press "Save picture". | "Can be shown". The picture is on the public page. | |
| 8.15 | Tick "Permission has been withdrawn. Hide this picture." and save. Then press "Delete picture". | Hidden, then gone after you confirm. | |

### Area outlines and positions

| # | What to do | What you should see | Pass / Fail |
|---|---|---|---|
| 8.16 | Open "Areas", then an area. Click the map to add at least four points around it. | A count of positions inside and the size in sq km. | |
| 8.17 | Press "Undo", then add the point again. Press "Save and confirm". | "Saved and confirmed." | |
| 8.18 | Press "Add an area", give a name and click the map for its centre, press "Add area". | The new area, not public, with no outline. | |
| 8.19 | On a project's "Position" section, drag the pin, tick "Position checked", press "Save position". | "Checked by" your email and the time. The area follows the pin. | |
| 8.20 | Open "Position review". Look at the tabs "Not trusted", "Trusted, to accept", "Accepted", "Rejected". | Projects with a reason and a map. It is empty if nothing has been imported. | |
| 8.21 | If there are items: choose one, press "Accept this position". For another, press "Reject the pin". | "Accepted." and "Rejected." | |
| 8.22 | If an area offers trusted positions together: open it, check some pins, press "Accept ... trusted positions". | It asks you to confirm, then moves them to "Accepted". | |

### Import from RERA Inspector

Do this only if the developer has placed a test extract on the test site.

| # | What to do | What you should see | Pass / Fail |
|---|---|---|---|
| 8.23 | Open "Imports" and press "Dry run". | A run marked "Finished (dry run, nothing kept)" with counts. | |
| 8.24 | Press "Run import" and confirm. | A finished run. New projects are Held or Register, and none is published. | |
| 8.25 | Open Karnala Heights in the admin. | Your changes from 8.4 to 8.8 are still there. | |

### Staff and activity (`admin`)

| # | What to do | What you should see | Pass / Fail |
|---|---|---|---|
| 8.26 | Open "Staff", add a person with a test email, then press "Switch off" for them. | Added, then "Off". | |
| 8.27 | Open "Activity". | Your changes and number views, with who and when. | |

## 9. Privacy

| # | What to do | What you should see | Pass / Fail |
|---|---|---|---|
| 9.1 | Open "Privacy notice" from the sign-in box. | It opens in a new tab. Company name and grievance contact still say "to be confirmed". | |
| 9.2 | Sign in and press your number. | Your two choices, as you left them. | |
| 9.3 | Untick "Call or WhatsApp me about projects I view." | Saved at once. On the desk, your lead says "Do not contact". | |
| 9.4 | Press "Delete my data", then "Yes, delete everything". | You are signed out. | |
| 9.5 | Look for your lead on the desk (reload). | It is gone. | |
| 9.6 | Sign in again with the same number. | Both choices are empty and the saved list is empty. | |

## Faults found

Write one row for each fault. A photo or screenshot helps.

| # | Step number | What happened | Phone or computer, and browser | Your name | Date |
|---|---|---|---|---|---|
| | | | | | |
| | | | | | |
| | | | | | |

Send this list to: **[fault contact to be confirmed]**. See `HANDOVER.md`.
