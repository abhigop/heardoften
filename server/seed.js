/**
 * Fictional project-management workspace. Each line below is a separate customer
 * statement. Dates are relative to installation, identities and order repeatable.
 */
const topics = [
  [
    't1',
    'Slow dashboard loading',
    'Reporting',
    'In progress',
    'u1',
    'High',
    'Large portfolios take up to a minute to open. Team leads miss updates in standups and have started using yesterday’s screenshots instead.',
    'Performance',
    'dashboards',
    58,
  ],
  [
    't2',
    'More export formats',
    'Reporting',
    'Exploring',
    'u2',
    'High',
    'Teams rebuild charts and tables by hand for client reviews. They want editable spreadsheets, slides and print-ready PDFs that keep their filters.',
    'Feature request',
    'exports',
    46,
  ],
  [
    't3',
    'Slack notification controls',
    'Notifications',
    'Planned',
    'u3',
    'Medium',
    'Busy channels bury direct mentions under routine activity. People want individual controls for event types, channels and quiet hours.',
    'Feature request',
    'slack',
    39,
  ],
  [
    't4',
    'Mobile app crashes',
    'Mobile',
    'In progress',
    'u2',
    'Critical',
    'Field teams lose notes when the app closes during uploads or when switching apps. The most disruptive reports involve photo attachments on active tasks.',
    'Bug',
    'stability',
    33,
  ],
  [
    't5',
    'Custom user permissions',
    'Security',
    'Exploring',
    'u1',
    'High',
    'Standard roles give contractors and team leads broader access than they need. Admins want to control specific actions within each project.',
    'Feature request',
    'permissions',
    28,
  ],
  [
    't6',
    'Recurring tasks',
    'Workspace',
    'Planned',
    'u3',
    'Medium',
    'Teams duplicate checklists for shifts, reviews and monthly close. They need repeating schedules that account for business days and completion dates.',
    'Feature request',
    'scheduling',
    25,
  ],
  [
    't7',
    'Reliable calendar sync',
    'Integrations',
    'In progress',
    'u3',
    'High',
    'Date changes sometimes leave stale or duplicate events in connected calendars. People check both apps before planning their week.',
    'Bug',
    'calendar',
    21,
  ],
  [
    't8',
    'Easier guest access',
    'Onboarding',
    'Exploring',
    'u1',
    'Medium',
    'Clients get stuck accepting project invites, especially when their work and personal emails differ. Teams revert to sending screenshots for review.',
    'Usability',
    'guests',
    19,
  ],
  [
    't9',
    'Faster project setup',
    'Onboarding',
    'Shipped',
    'u2',
    'Medium',
    'Teams want to start from a reusable project template. Early adopters of the new setup flow are reporting time saved and a few missing defaults.',
    'Usability',
    'templates',
    17,
  ],
  [
    't10',
    'Search across projects',
    'Workspace',
    'New',
    null,
    'Medium',
    'People remember a phrase or a teammate but forget which project held the conversation. Searching one board at a time slows down handovers.',
    'Feature request',
    'search',
    16,
  ],
  [
    't11',
    'Flexible seat billing',
    'Billing',
    'Exploring',
    'u1',
    'High',
    'Seasonal teams and agencies want to adjust seats mid-cycle and see the cost before inviting a temporary collaborator.',
    'Pricing',
    'seats',
    13,
  ],
  [
    't12',
    'Dark mode',
    'Workspace',
    'Shipped',
    'u2',
    'Low',
    'People working late asked for a darker interface that follows their system setting. Reports after release focus on chart contrast and embedded views.',
    'Usability',
    'appearance',
    12,
  ],
  [
    't13',
    'Single sign-on setup',
    'Security',
    'New',
    null,
    'High',
    'IT admins need a safer way to test SAML and map groups before enforcing single sign-on across the company.',
    'Usability',
    'sso',
    10,
  ],
  [
    't14',
    'Bulk task editing',
    'Workspace',
    'Shipped',
    'u3',
    'Medium',
    'Project leads want to update dates and assignees on many tasks at once. Teams using bulk edit still need a way to preview the affected rows.',
    'Feature request',
    'bulk edit',
    9,
  ],
  [
    't15',
    'Clearer email digests',
    'Notifications',
    'Closed',
    'u3',
    'Low',
    'Readers want the daily email to highlight overdue work and decisions. The shorter digest now puts action items first.',
    'Usability',
    'digest',
    7,
  ],
  [
    't16',
    'Offline access',
    'Mobile',
    'New',
    null,
    'Medium',
    'Transit and site teams need to read task details and save updates when a connection drops. They want to know which changes have synced.',
    'Feature request',
    'offline',
    6,
  ],
].map(([id, title, area, status, ownerId, priority, description, category, tag, count]) => ({
  theme: { id, title, area, status, ownerId, priority, description },
  category,
  tag,
  count,
}))

// Sentiment first (+ positive, - negative, = neutral, ~ mixed), then optional
// urgency (! high, * critical) and optional category override. Theme defaults
// keep the statements readable while preserving exceptions like questions.
const quotes = {
  t1: `
-! Our dashboard takes nearly a minute to load. By the time it opens, standup is halfway over.
- I can make a cup of coffee while our portfolio dashboard loads.
- Every time I switch back to the dashboard, the charts start loading from scratch.
=B Is the revenue widget supposed to stay blank for the first twenty seconds?
~ The new charts are great once they appear. Opening the dashboard still takes forever.
- My dashboard gets slower with every project we add.
=Q Does the dashboard cache results between visits?
-! It takes forty seconds to see my numbers before a client call.
- We have to open the reports tab before the meeting starts or everyone sits waiting.
- The dashboard spinner just keeps going on our larger workspace.
=F Please load the top cards first and let the rest of the dashboard fill in later.
- Our weekly overview needs two refreshes before anything shows up.
~ Small dashboards are quick, but our company overview hangs on the last chart.
-! We moved the Monday review to a spreadsheet because the live dashboard is so slow.
- My team’s dashboard takes longer to open than the entire project board.
- The reporting home page freezes if I change the date twice.
-! Twenty projects in this dashboard and we’re already seeing a minute of lag.
+ Our smaller dashboards open almost instantly since the update.
- All I want is the overdue count. Why do I have to wait for every chart to finish?
- The empty state shows up for ten seconds before the actual dashboard. I thought our data was gone.
~ Great layout on the overview, painfully slow refresh though.
- Timing this from London today. Thirty-four seconds from login to the first graph.
-! A customer watched our loading screen for an awkward amount of time during a demo.
- On a fresh browser tab, the executive dashboard just crawls.
=Q Is there a limit on the number of widgets before performance drops?
- Switching from this week to last week locks up the dashboard controls.
- Our dashboard was fast until we added the capacity chart.
- I gave up on the live dashboard and pasted last night’s numbers into the deck.
=F Could you show saved dashboard results while the latest ones load?
- Task pages open fine. The reporting dashboard is where everything slows down.
~ Yesterday the dashboard came up in seconds. Today I’m back to the spinner.
-! My directors won’t use a dashboard that takes this long to open.
- I get a blank overview for ages after choosing a different team.
- Spending more time waiting for the reports to load than reading them.
- The page responds so slowly that I often hit refresh twice by mistake.
=B The dashboard doesn’t start rendering until I resize the window.
-! Loading our quarterly view timed out during planning again.
- A single filter change triggers a full dashboard reload.
- Our delivery dashboard is almost unusable when everyone signs in at nine.
~ The quick summary helps, but drilling into any chart takes a long time.
- The dashboard loads one tile every few seconds. Can they run together?
- It used to take five seconds to get to the dashboard. I counted thirty today.
- Opened the overview from a bookmark and got a white page for half a minute.
=Q Would archiving completed projects speed up the main dashboard?
- We see the skeleton cards for ages even with a fast connection.
-! Had to skip our workload review while we waited for the dashboard to respond.
- The charts lag behind the date picker, so I’m never sure which week I’m reading.
+ Faster refresh on the team dashboard today. Whatever changed, please keep it.
- Changing workspaces takes me straight to a slow-loading overview every time.
-! Our largest portfolio hits a timeout whenever we open the dashboard on Monday.
- Two charts on the same dashboard load at completely different speeds.
~ I like the new drill-downs. I wish the dashboard behind them stayed loaded.
- The dashboard gets stuck on “Fetching results” most afternoons.
=F A lightweight view for daily standups would help while the full dashboard loads.
- Even an empty dashboard takes a few seconds before I can add a widget.
- Could you look at the delay when I open our saved reports from the sidebar?
- My dashboard pauses for about a minute after I clear all filters.
-! We had to postpone reviewing the weekly metrics because the overview never finished loading.
- The browser becomes unresponsive until the dashboard finishes drawing the charts.
- Our progress dashboard is always the slowest screen in the app.
~ Loads fine for me on desktop, but the same dashboard is very slow on my tablet.
- Fifteen seconds between choosing a team and seeing their numbers is rough.
- Is anyone else staring at gray boxes on the overview every morning?
-! We’re avoiding live dashboards in customer meetings until this delay is fixed.
=Q Can I disable the activity feed to make my dashboard open faster?
- The annual report loads quickly by itself but crawls when embedded on a dashboard.
- Our workspace overview takes much longer than it did last week.
- I keep losing my train of thought waiting for each chart to refresh.
+ The first few tiles show up much sooner on our operations dashboard now.
- The dashboard briefly shows stale totals and then spends half a minute recalculating them.
-! It’s taking a full minute to see which projects are red. That’s a problem during incident reviews.
- Every widget spins again when I return from a task. It’s exhausting.
- The dashboard stalls even after I remove the bigger reports.
~ Love the portfolio summary. The long wait to open it makes it hard to use daily.
- We can load the raw task list instantly, yet the same data takes ages on the overview.
=F Would love a progress indicator for the big dashboards so I know something is happening.
- The saved manager view is slow enough that I leave it open overnight.
-! Our project health dashboard missed the screen share twice this morning while it was loading.
- I can scroll around, but the dashboard cards stay empty for the first thirty seconds.
- Narrowing the dashboard to one department didn’t improve the load time.
- Is there a fix coming for how long the homepage graphs take to appear?
- Clicking a tile does nothing until the whole dashboard finishes.
~ The first load after lunch is slow, then everything feels normal again.
- Our overview hangs when the backlog chart has more than a few hundred tasks.
-! I need the status dashboard to work in real time during our launch calls.
- On my laptop, loading the dashboard makes the fans spin up and the whole tab stutter.
=Q Is dashboard speed tied to how much history we keep?
- We’re seeing a long pause before the first request on the analytics page.
- The standup view takes so long that we ask everyone for updates out loud instead.
- I’ve started opening the dashboard in a second tab so I can keep working while it loads.
- Our client dashboard takes nearly twice as long to open after adding custom fields.
`,
  t2: `
= Could we export charts to PowerPoint? I rebuild the same slides for every board meeting.
= I need an Excel file with a separate sheet for each project.
~ The CSV is handy, but our finance team needs formulas preserved in Excel.
= Can you add a PDF option for client-facing reports?
= Let me download a chart as an SVG for our design reviews.
- I’m tired of stitching screenshots together because there’s no slide export.
=Q Is there a way to save this report directly as an XLSX?
= A one-page PDF of the timeline would be perfect for site visits.
= We’d like a JSON export of project history for our internal archive.
~ Great reporting tools. We still have to use another app to produce a printable PDF.
= Export to Google Sheets would save our analysts a lot of copying.
-! We can’t submit our quarterly reports as CSV. Procurement needs a signed PDF.
= Is a Word export on the roadmap for project briefs?
= I’d like to save a filtered board as a high-resolution PNG.
= Our PMO asks for a spreadsheet with dates stored as dates.
= Give me a way to download the Gantt chart as a landscape PDF.
~ CSV gets me halfway there. An Excel workbook with the grouping intact would finish the job.
= Being able to drop the dashboard straight into a slide deck would be huge.
=F Any chance of a Markdown export for the release notes?
- Our client can’t open the raw data file. We need something they can print.
= I send progress reports to partners who only use PowerPoint.
=Q Where do I find the option to download a dashboard as an image?
= Please include a PDF export without the navigation and filter controls.
= I’d use a spreadsheet export every week if it kept the column widths.
- Reformatting a CSV in Excel before every review is eating up my Friday.
= Would love to export multiple charts to a single presentation.
~ The numbers come through fine. Losing the color coding in the export is painful.
= Can you support open document spreadsheets? Our team runs LibreOffice.
= A CSV for the data and a PDF for the client in one download would be ideal.
= We need the full project summary in a format our account managers can edit in Word.
= Add a high-quality image download for individual charts, please.
-! I had to redraw the roadmap for an investor update. Please let us export slides.
= Please provide an accessible PDF option for reports shared outside the company.
= I’d like one workbook with tabs for active and completed work.
~ Love the charts in the app. Wish I could carry them over to Keynote.
= Any plans to export a board in a format that Miro can import?
= Our compliance archive takes PDF/A documents. Can reports be saved that way?
= A downloadable Excel version would make reconciliations much easier.
= Let us choose between raw data and a formatted report when we export.
=Q Can I download just the visible columns into Google Sheets?
- Printing the browser page cuts off half the roadmap. We really need a proper PDF.
= Please add a slide deck download with a title and date on each page.
= We’d like to export comments as a text file along with the project summary.
~ We can export the task list now, which helps. The milestone chart still needs a screenshot.
= Make it possible to export a saved view as JSON through the API.
= We use our own presentation template and need editable chart objects.
= A PDF of all open issues grouped by owner would be useful in handover meetings.
- An image export would spare us the blurry screenshots in our monthly newsletter.
= Can I get the dashboard as an Excel pivot table?
= Let me save timelines as vector graphics so we can print them on a wall.
= We share progress in Google Slides. A direct export would be lovely.
=Q Are there any file formats besides CSV for downloading project data?
= Our clients have asked for a printable copy of their project plan.
= It would be great to export the current report as HTML for our intranet.
~ Nice clean data in the CSV. I’d love a version with the same charts I see on screen.
= Please add a PowerPoint option to the download menu in Reports.
- Having to rebuild the backlog report in Excel each week is frustrating.
= Would it be possible to export tasks and their attachments in a ZIP file?
= I’d like an Excel download that keeps subtask indentation.
= Our leadership team expects a single PDF with all dashboard pages.
=Q Can I save a report as a PNG with a transparent background?
= Could you add a spreadsheet export that includes the applied filters in the header?
- This report is great until I have to share it with someone who needs an editable file.
= Our auditors need a timestamped PDF of the board at month end.
= We export to Excel every morning. A native workbook would avoid the import wizard.
= A simple Markdown table would be handy for pasting into our team wiki.
= Please offer PDF pages sized for A4 and Letter.
~ The CSV export works reliably. Wish there were an option for a slide per project too.
= We want to pull raw project information as JSON into the warehouse.
=Q How do people get a clean copy of a roadmap into a presentation?
= A print-ready PDF of the workload view would help with shift planning.
- We’re copying every chart into a deck by hand. There must be a better way.
= Let the export include a summary sheet and one tab per assignee.
= We need a file our client can annotate without buying another license.
= Can you add PDF export for archived projects too?
= XLSX support would save me having to fix accented names when importing CSV files.
~ Love the new report builder, still waiting for a download as PowerPoint.
= We’d like a way to save each chart as a separate image at double resolution.
=Q Is there an export format that keeps links to the original tasks?
= A nicely formatted Word document would be useful for steering committee updates.
= Our planning team needs a spreadsheet they can sort without splitting the columns first.
= Can you make the report downloadable as a slide with editable labels?
- We have a hard time getting a PDF that looks like the board on screen.
= Export the notes in plain text so we can include them in meeting minutes.
= An Excel export with conditional formatting would make my day.
`,
  t3: `
= Let me mute task updates in Slack and still get a ping when someone mentions me.
- Our Slack channel gets a message for every tiny edit. Real questions get buried.
= Can I turn off completion notices in Slack just for myself?
= A single Slack summary at lunchtime would work better for our team.
~ Love seeing assignments in Slack, but the status changes never stop.
-! The Slack bot woke our on-call engineer for a spelling correction.
= Please let us choose which projects send updates to a channel.
+ Being able to silence one noisy Slack channel is a lifesaver.
- I switched off the integration entirely because there were too many pings.
=Q Where do I adjust the Slack bot’s quiet hours?
= We only want Slack alerts when something is blocked or overdue.
+ The new Slack preferences made it much easier to follow my own tasks.
- Every comment gets posted to Slack twice when I’m watching the project.
= Let people pick their own Slack notification frequency.
~ The Slack integration saves me a lot of time. I wish weekend messages could wait until Monday.
= Add a Slack digest for low-priority updates.
+ Thank you for letting us turn off the automatic Slack announcements.
- I’m getting private Slack messages for cards I haven’t touched in months.
= Can we route urgent updates to a separate Slack channel?
=Q Is there a way to pause Slack reminders while I’m on vacation?
+ Muting project activity in Slack gave our team a much calmer morning.
= One Slack thread per task would keep the channel readable.
- The bot posts an update for every subtask in a bulk operation.
= Give project owners the ability to set Slack defaults for the whole team.
+ I finally figured out how to keep only assignment alerts in Slack. Much better.
- There’s so much chatter from this integration that we missed a blocker yesterday.
= I want to opt out of Slack pings for tasks I create myself.
~ Good control at the project level, still too many Slack DMs from old boards.
= Let me configure working hours for the Slack integration in my time zone.
+ The Slack reminders are useful now that our admin trimmed down the event list.
= Can I leave comments on but turn off due date changes in Slack?
- We muted the channel after the bot posted an entire backlog import.
= I’d like Slack alerts for priority changes only.
+ I appreciate that disconnecting one Slack channel leaves the rest alone.
= Please add a switch for Slack notifications from archived projects.
~ I like the direct pings for mentions. The channel copy of the same message feels redundant.
= A setting to batch Slack notifications for five minutes would help on busy days.
+ Sending the launch updates to a dedicated Slack channel has worked out really well.
=Q Can we set different Slack preferences for client channels?
- Nightly automations send dozens of Slack messages while our team is asleep.
+ It’s much easier to spot customer escalations now that I can mute the routine Slack posts.
= Could the bot skip Slack notifications for changes made by an automation?
= We need Slack reminders to respect the workspace holiday calendar.
- Disabling email was easy. Finding the equivalent Slack setting took me all morning.
+ I can follow releases in Slack without reading every task change now.
= Let people snooze project notifications in Slack for an hour.
- Our design channel has more bot messages than actual conversations.
= I’d like to keep replies in a thread and send new issues to the main Slack channel.
+ A separate Slack channel for overdue work has been a big help.
=Q If I mute a project in the app, can that carry over to Slack?
~ Slack reminders are handy until someone updates a hundred cards at once.
+ The channel picker makes it easy to keep project updates out of our general chat.
= Please add a preview of what each Slack notification setting sends.
- I get a ping on Slack every time someone moves a card, even between identical columns.
+ Turning off Slack DMs for projects I just observe fixed most of the noise.
= Could we filter Slack announcements by label?
= We’d like due date reminders in Slack during business hours only.
+ Thanks for giving each of our teams a choice of Slack channels.
=Q Can our guests choose whether to receive the project bot’s messages?
- Three separate Slack alerts for one assignment feels excessive.
+ Our channel is finally quiet enough for people to read the bot’s updates.
+ The Slack controls are easy to explain to new hires. We set them up on day one.
`,
  t4: `
-* The app closes when I attach a photo to a task. I’ve lost two site notes today.
-! On my iPhone the app quits every time I open the project camera.
- Android app just kicked me out while I was typing a comment.
-* I can’t finish a safety checklist. The app crashes on the final upload.
-! Switching back from Maps makes the mobile app restart and clear my draft.
- Tapping the paperclip on my phone sends me straight to the home screen.
- The tablet app closes if I rotate it with a task open.
-! It crashes halfway through a voice note and nothing gets saved.
- Opened a notification on Android and the app immediately quit.
-* Our inspectors can’t submit site photos from any of the company iPads.
- The app stops responding whenever I open a board with a lot of images.
-! Every attempt to upload a video on my phone ends in a crash.
- I have to reopen the iOS app after nearly every attachment.
~ So much nicer to use on a phone now, but it still closes when I attach a large file.
- My Pixel goes back to the launcher whenever I try to add a second picture.
-! The app keeps crashing when I check off the last item on a list.
- The iPad app freezes on the activity tab, then disappears.
-* We lost a full inspection report when the mobile app shut down.
- I’m seeing a crash loop on Android after signing back in.
-! As soon as I open a task from a push notification, the app force closes.
- The screen goes black and I land back on my phone’s home screen.
- I can reproduce the iPhone crash by opening a PDF and tapping back twice.
-! The app closes before the photo upload completes on cellular.
- Editing a long description on mobile sometimes shuts down the app.
- Going from landscape to portrait with the keyboard up crashes the tablet view.
-! We’re writing reports in Notes now because the mobile app keeps losing them.
- The Android app dies when I use the camera instead of choosing from my gallery.
~ Easier to find my tasks on iOS. Still getting random crashes in the comments.
- When Face ID unlocks the app, it sometimes closes right away.
-! I had to take the same site photo four times because the app kept quitting.
- A crash on startup is keeping me out of the mobile app this morning.
- The app crashes on my older iPhone when I scroll through a long timeline.
-! I lose the entire draft on Android if I answer a call during an upload.
-* The mobile app won’t stay open long enough to record delivery confirmation.
- Picking several photos at once crashes the Android app.
- The app shuts down when I tap the thumbnail of an attached image.
-! My phone restarted the app while I was editing a customer note in the field.
- Every other time I move a task on mobile the app disappears.
- iOS closes the app when I try to paste in a screenshot.
-! A contractor reported that the phone app crashes as soon as he opens our punch list.
- Our tablet app hangs and quits on boards with lots of subtasks.
- It’s crashing when I change an assignee from the Android quick menu.
-* None of our field engineers can open the latest project on mobile without it crashing.
-! The progress bar reaches the end, the app closes and my photo never appears.
- Watching a clip inside a task crashes the iPad app.
- Scanning a document on my phone causes an immediate crash.
-! I can’t use the image picker in the latest iOS version. It boots me out.
- The Android app keeps closing when the keyboard pops up.
-! My whole team is seeing the same crash when resuming from the lock screen.
- Adding a photo from the gallery works once. The next one closes the app.
~ It’s stable on my tablet, but I’m still seeing the upload crash on my phone.
- The app closes after I grant camera access on a new device.
-! I lost my checklist edits when I switched from Wi-Fi to mobile data and the app quit.
- My iPhone crashes back to the home screen when I open the weekly planner.
-! It closes if I save a task right after adding an attachment.
- Android crashes when I follow a deep link to a comment.
~ Better than the last build, although a panorama still takes down the iOS app.
- Mobile app freezes hard when selecting a folder from cloud storage.
-! We get a blank screen and then a crash every time we try the camera on a site visit.
- The mobile app shuts down after the third or fourth file preview.
- Uploading a photo in portrait mode still crashes on my Samsung phone.
+ The latest iOS update fixed the crash I was getting on the photo screen.
+ I can finally switch apps while writing a task without losing my work.
+ Uploaded our whole site walk from Android today without a single crash.
+ My phone no longer kicks me out when I answer a call mid-edit.
+ Thanks for the quick patch. The camera opens normally on our tablets now.
+ The mobile app has stayed open all week, even with large attachments.
+ Tried the same images again today and the upload went through on the first attempt.
+ I haven’t seen the startup crash since installing the latest Android build.
+ I’m back to taking photos directly in the app. The fix worked for me.
+ Opening a task from a notification is smooth again on iPhone.
+ Great job fixing the issue with adding multiple photos. I can do a whole room in one go.
+ First field day in a month where the phone app didn’t crash on me.
+ Rechecked the rotation crash on my iPad and it’s gone. Thanks.
+ Video attachments are working again on mobile. No more force closes here.
`,
  t5: `
= We need a role that can edit tasks but can’t change the project budget.
= Is there a way to let our leads approve work without giving them admin access?
-! Giving a contractor full edit rights just to upload documents is a risk for us.
= Add a permission for creating projects separately from managing the workspace.
= We’d like our finance team to see cost fields that are hidden from everyone else.
= Let me copy an existing role and adjust a few permissions.
~ The basic roles are easy to understand, but our vendors need narrower access.
= Can I grant export access to a specific group of people?
+ The project-level roles have made it much easier to keep client work separate.
= We want an auditor role with read access across all projects.
-! Our coordinators need to assign people without being able to remove a project.
= Please let us lock individual fields after approval.
=Q Can a team manager invite people without becoming a workspace administrator?
+ Having a separate viewer role means I can bring leadership into the board safely.
= Custom role templates would help us onboard each department consistently.
= We need different rights for the same person in two different teams.
- Our contractors have access to more client information than they need.
= Could we restrict who can mark an issue as resolved?
+ I like being able to control permissions per project now.
= Our legal team only needs to comment on one section of the plan.
-! We’re holding off on rollout until we can separate billing and project admin rights.
= I want interns to log time but leave the estimates locked.
= Please add a way to preview the board as another role.
+ The permissions summary makes our quarterly access review much easier.
= Allow team leads to edit the workflow for their own board.
~ I can limit who sees the project, which is good. I still need to protect specific columns.
=Q Can I create a role that manages members without seeing task details?
+ We moved our external reviewers to comment-only access this week. It works well.
- Our only choices seem to be read everything or edit everything.
= I need an approval-only role for department heads.
= Permissions that expire at the end of a contract would save a lot of cleanup.
+ Love that I can keep a private project hidden even from other team leads.
= Let admins control which roles can move tasks to another workspace.
-! We can’t give a supplier the ability to change our deadlines.
= Can we have a custom permission to manage integrations?
+ The access labels on the members page helped me catch a role assigned by mistake.
= Inherit role settings from a parent team and let us override them on a project.
= We’d like to hide internal notes from our customer-facing roles.
~ Viewer access is useful. We also need a viewer who can download attachments.
+ Role changes take effect right away, which makes access reviews much less stressful.
=Q How do I give our project owner permission to edit templates?
= Give me control over who can reopen completed tasks.
+ Assigning access to a group saved me a lot of individual invites.
- I had to make three people admins just so they could update the project settings.
= A role builder with a list of permitted actions would fit our approval process.
+ We’ve been using the read-only role for audits and it’s worked really well.
+ Great to see exactly which projects each role can access in one place.
+ Our coordinators can now work on assigned boards without touching other departments.
`,
  t6: `
= Could a task repeat on the last working day of each month?
= We duplicate the same opening checklist for every shift. Please let it repeat.
= I’d like the next task to appear two weeks after I complete the current one.
- I keep forgetting to copy our monthly maintenance reminders.
= A recurring task for every second Tuesday would cover our release process.
= Let us skip weekends when scheduling a repeating checklist.
=Q Can I create weekly recurring tasks from a template?
= It would help if a fresh copy of the inspection list appeared every morning.
~ Duplicating a task is simple, but I’d love to set it once and have it recur.
= We need a quarterly review task that keeps the same owner and subtasks.
= Please support every other Friday as a repeat option.
+ The repeat shortcut on my weekly tasks saves a few minutes every Monday.
= We have a daily routine that only applies on days the store is open.
= Let me pause a recurring task while the assignee is away.
- I have twelve copies of the same month-end task cluttering my backlog.
= A yearly reminder for policy reviews would be great.
= Can you make a recurring task respect local public holidays?
= We want to rotate the owner each time the on-call checklist repeats.
+ I use the simple weekly repeat for team check-ins and it’s been solid.
=Q How do I set a task to recur until a project ends?
= I’d like a repeating task to start with an empty checklist each time.
~ Weekly reminders work nicely. Our payroll cycle is every two weeks, though.
= Schedule a new card when the previous one is marked complete.
= Please add a way to edit all future instances of a task at once.
+ The recurring Monday agenda means our standup notes are always ready.
= Our equipment checks happen every ninety days after the last service.
= Let recurring tasks land in a specific column each time.
- I spent an hour scheduling the same task for every branch and every week.
= Can we have a recurring bill review on the first and fifteenth?
+ Glad the weekly repeat keeps the original assignee. One less thing to check.
= We run an end-of-shift checklist twice a day. Could tasks repeat by the hour?
= Allow exceptions for a single occurrence without changing the whole series.
+ Our Friday roundup now appears on its own every week. That’s been very handy.
= Could you keep the history of completed instances linked to the recurring task?
= My monthly task should fall on Friday when the due date is a Sunday.
+ Repeating the weekly handoff has stopped that task from falling through the cracks.
=Q Can a recurring task have a different due date and reminder date?
+ The basic repeat option is perfect for our weekly inventory count.
`,
  t7: `
-B Moving a deadline on the board leaves the old event in Google Calendar.
-! My whole team showed up on the wrong day because the date change never synced to Outlook.
=Q How often does the calendar connection pick up changes?
+ The calendar sync caught every moved deadline this week. Thanks for the fix.
- I see the same milestone twice on my calendar after reconnecting.
~ I like the calendar view, but edits I make in Outlook don’t come back to the task.
+ Connecting my work calendar took less than a minute and all the deadlines came over.
=F Please let us choose which projects sync to Google Calendar.
- An all-day task appears a day early in Apple Calendar.
+ Our launch dates finally match on the board and in Outlook.
=Q Does calendar sync work both ways when I change the start time?
- My Google Calendar still shows tasks that were completed last week.
+ The calendar feed has made it easy to plan around client milestones.
-! The Outlook integration stopped updating and we missed a review call.
+ Nice that a rescheduled task now moves in my calendar without an extra step.
~ Most events come through quickly. Recurring tasks sometimes show up twice.
=F We need to sync only the tasks assigned to us.
+ I use the calendar integration every day to block out my workload. It’s a huge help.
- The calendar feed is still showing last Friday’s deadlines.
+ New tasks are arriving in my Google Calendar almost immediately now.
-! We’ve had to keep a second calendar because changes take hours to appear.
=Q Is there a button to force a refresh of the calendar feed?
+ I changed the deadline in a meeting and saw it update on my phone straight away.
- The integration keeps reconnecting to my personal calendar instead of my work one.
+ My calendar finally has the same dates as our project timeline.
~ Love having the dates in one place. The time zone gets confusing for our Sydney team.
- My afternoon meetings land at midnight after syncing from the project.
+ We rely on the shared calendar for deliveries and the sync has been dependable lately.
=F Please include the task owner in synced calendar events.
- I’m getting an extra event every time I edit a due date.
+ The new calendar connection brought across all my milestones with the right times.
- Team holidays moved by one day when I subscribed to the calendar.
+ I can plan my week in Outlook and know the task dates are current.
=Q Can I keep a private task title hidden in a shared calendar?
- Calendar updates only seem to happen when I reopen the integration settings.
+ Our shared deadlines feed works beautifully in Apple Calendar.
- Renaming a task never changes the name of its calendar event.
+ Seeing my assigned work alongside meetings has made planning much easier.
- The Google Calendar connection silently expired around the start of the month.
+ No more duplicate calendar entries after reconnecting. Much appreciated.
`,
  t8: `
- My client clicked the invitation and ended up in an empty workspace.
=Q Does every external reviewer have to create an account?
+ Inviting a client as a guest was much quicker this time.
=F Can you let a guest view the design through a secure link?
-! We’re trying to get sign-off today and our guest keeps landing on the login screen.
~ The invitation email looks clear. The steps after clicking it confused our client.
+ Our copywriter got access on her first try, even from her phone.
- Contractors keep signing up with the wrong address when they accept an invite.
=F A reminder for guests who haven’t opened an invitation would help.
+ The guest welcome page explained exactly where to leave feedback.
- I had to share my screen because my customer couldn’t get past the workspace picker.
=Q Can I resend an invitation to a different email without starting over?
+ It’s great that clients land right on the project we invited them to.
=F We’d like an option for guests to sign in with a one-time code.
-B A guest invite expired before the person could use it, less than an hour later.
+ The new guest link saved us a long onboarding call with our agency.
- A client with two Google accounts gets stuck in a loop accepting our invitation.
~ Sharing one board is easy once the guest is in. Getting them there took three emails.
=Q Where can I check whether an outside reviewer accepted the invitation?
+ My client joined directly from the invitation in her inbox. Very smooth.
=F Could we add a personal note explaining what the guest needs to review?
- Our supplier thought the invitation was asking them to start a paid trial.
+ We invited our first external partners today and didn’t need to write any instructions.
=Q Can I invite someone as a guest if they already have their own workspace?
-! We’ve had two clients give up and ask for a PDF because joining was so difficult.
+ The guest badge is helpful. Our partners can tell they’re in the right account.
=F Let us send one invite for a group of projects a vendor works on.
- External users shouldn’t have to name a new team to see a shared task.
+ Guest onboarding feels much shorter than when we first tried it.
=Q Is there a way to see the invitation from the guest’s perspective?
+ First time a customer was able to open the board and approve work without calling me.
`,
  t9: `
+ The new project templates saved us a whole afternoon setting up a client workspace.
+ We went from a blank board to a working sprint in under five minutes.
+ Love that our standard checklist comes across when we start a project from a template.
+ I made a template for client launches once and we’ve reused it every week.
+ The guided setup is clear enough that new hires can create their own projects.
~ The template gallery helps a lot. Choosing a starting date is still a little confusing.
+ Our regional teams are finally starting from the same project structure.
+ Being able to preview a template before applying it is a nice touch.
=F Can you include custom fields when saving a project as a template?
+ The new client onboarding template has exactly the stages we need.
+ I used to block an hour for setting up a new project. It took me ten minutes today.
+ Pre-filled example tasks made it obvious how to use the board.
=Q Can I make a team template the default when we create a new project?
+ Starting from our last campaign is a huge improvement over rebuilding every column.
+ Our operations lead rolled out a new project template across four offices this morning.
+ Saving a project as a template has made our handovers much more consistent.
~ The starter templates look great, but the sample due dates carry over into the new board.
+ Thank you for putting the templates right in the create project menu.
+ I was able to get a content calendar running before my first training call.
+ The setup flow remembers our team and that saves a surprising number of clicks.
=F Please let us share a starter template with just one department.
+ The template for product launches gave us a useful starting point for our first release.
+ Nice work on the project wizard. I could see what each step would add.
- It takes too many steps to turn a saved template into a live project.
+ Keeping the same labels across new projects has cleaned up our reports.
+ Our intern set up a new campaign from the template with no help from me.
=F Could we organize our saved templates into folders?
+ The option to skip sample tasks made my first real project much easier to start.
+ I appreciate that templates copy the workflow without copying old conversations.
- I can’t tell which of the similarly named templates is the current version.
+ The starter board helped us run planning the day we signed up.
`,
  t10: `
= We need to find comments across all projects, even the archived ones.
- I remember exactly what my teammate wrote and have no idea which board to search.
= Please add a workspace search that includes file names.
+ The new search shortcut takes me straight to projects I use all the time.
= Can I search every team I’m a member of in one go?
~ Search is fast on a single board. I’d love the same experience across projects.
=Q How do I look up every task a former colleague worked on?
= Include the project name beside each global search result.
+ Searching by task ID gets me to the right board every time.
- I opened six projects to find one discussion about a pricing decision.
= Let me narrow a workspace search by the person who left a comment.
+ I found a task from last year in seconds by searching for its title.
= We want to search attachment contents across client projects.
=Q Is there a way to search for an exact phrase in all our boards?
+ Quick search has replaced a long list of bookmarks for me.
- Looking up an old approval across our projects is a real chore.
= Give us an option to include closed projects in search results.
~ The project switcher is great for titles, but it misses the words inside tasks.
= We’d like search filters for team, date and author that work across workspaces.
+ Global title search is already saving us time on support calls.
= Please let search surface matching text from project notes.
- I have to remember which project owns a task before I can find it.
+ Love finding a board by typing only part of its name.
= I’d like a saved search for open blockers across all my projects.
+ The search results make it easy to jump between a parent project and its tasks.
+ Thanks for showing recent projects in search. Most days that’s all I need.
`,
  t11: `
= Could we pay for seasonal staff only during the weeks they’re active?
-! We were charged for a full month after giving a freelancer access for two days.
=Q When I remove a paid seat, does the credit show up on our next invoice?
+ Being able to see the extra seat cost before inviting someone is really helpful.
- We’ve been paying for empty seats since the end of our busy season.
= A day pass for contractors would make the pricing work for our agency.
~ The annual rate is reasonable, but adding short-term staff gets expensive fast.
=Q Is there a lower-cost seat for someone who only checks in once a month?
+ Thanks for making the prorated seat charge easy to find on the invoice.
- Our headcount changes every quarter and we can’t reduce the seat commitment.
= Give us the option to pause a license while someone is on extended leave.
+ We can now see unused seats before renewal. That saved us a call to finance.
=Q Do guest reviewers count toward our paid seat total?
-! A single extra collaborator moved us into a much more expensive pricing tier.
= We’d like to mix monthly and annual seats on one account.
+ Moving a paid seat from one contractor to another was straightforward.
= Let me set a spending limit before someone adds more paid seats.
- It’s hard to budget for client projects when adding a reviewer changes our bill.
=Q Can we switch to monthly billing for the extra seats during peak season?
~ Happy with the base plan. We’re struggling to justify a full seat for occasional editors.
+ The seat breakdown by department has made cost allocation easier.
= A pool of transferable seats would suit our rotating roster.
- We’re considering a different plan because we can’t scale seats back down after events.
=Q Which roles trigger a new paid seat when I send an invitation?
+ The billing preview showed us exactly how much the new hires would cost.
= Please send an alert before the workspace goes above its prepaid seat allowance.
- We added a part-time assistant and got a bigger bill than we expected.
+ Prorating the new seats made it easy to bring the wider team in mid-month.
`,
  t12: `
+ Dark mode follows my phone settings now. Much easier on my eyes during late shifts.
+ I work nights and the darker board has made a real difference.
+ So glad the app remembers dark mode when I switch projects.
~ The dark theme is lovely. Some of the chart labels are hard to read, though.
+ Finally a dark mode that keeps all our priority colors recognizable.
+ Thank you for giving the timeline a dark background too.
+ The automatic switch at sunset is exactly what I wanted.
-B The report opens with a bright white flash even in dark mode.
+ Much easier to read long comment threads with the dark theme.
+ I’ve been waiting for dark mode since we joined. It looks great on the tablet.
+ Our whole support rotation switched to the darker interface this week.
=F Please add a separate dark mode preference for each device.
+ The muted background is perfect for planning before sunrise.
~ I like dark mode on the board, but embedded documents are still bright white.
+ My system theme carried over on first launch. Really nice detail.
+ I can check tomorrow’s tasks at night without lighting up the room.
+ The dark theme has enough contrast for me to read small dates comfortably.
=F Could we get a shortcut to toggle between light and dark?
+ Our wall display looks much better in dark mode during evening shifts.
+ Love that the sidebar and the task drawer both respect the dark setting.
=Q Where is the option to follow the operating system’s appearance?
+ Dark mode works well with the color scheme we use for client labels.
+ The new night theme is one of those small changes I appreciate every day.
`,
  t13: `
=Q Can I test SAML login with a few accounts before enabling it for everyone?
-! We’re stuck mapping our directory groups during the single sign-on rollout.
=F Give us a backup login for admins while setting up SSO.
+ The single sign-on setup guide got us connected to Okta in one meeting.
- Our identity provider needs a callback URL and I can’t find it in settings.
+ Nice to see which attributes came through on the test SAML response.
=Q Can we enforce SSO on just one verified domain?
~ Connecting to Entra was easy. Working out which user groups had access took longer.
+ Our first SSO rollout went smoothly thanks to the setup checklist.
-! We need a way to verify the new certificate before changing the live SAML settings.
=F Please let us import the identity provider metadata instead of copying each field.
+ Testing sign-in before enabling it helped us catch a typo in the domain.
=Q Does single sign-on work for people who use a secondary email address?
- The SAML error only says login failed. Our IT team needs a bit more detail.
+ The setup instructions for Google Workspace were easy for a small team to follow.
=F We need a report of users who haven’t switched to SSO yet.
+ We got everyone signed in with our company accounts on the first day.
`,
  t14: `
+ Reassigned a whole sprint in one go. That used to take me an hour.
+ Bulk editing dates rescued our launch plan when the supplier slipped a week.
= Please let us preview the tasks affected by a bulk change.
+ Changing a label on every selected task is wonderfully quick.
~ Love the new multi-select. I’d feel safer with an undo button for batch edits.
+ I moved all our open tickets to the new owner before the handover call ended.
+ The bulk editor kept our filters in place while we updated the assignees.
+ Being able to shift a group of deadlines together is a big win for production.
= Can we apply a custom field value to all selected tasks?
+ I just fixed a month of missing project tags in two clicks.
- I have to scroll back to the top of the list to find the bulk edit menu.
+ Our triage meeting is shorter now that we can assign issues in batches.
+ Selecting a range and updating the priority works exactly how I expected.
`,
  t15: `
+ Starting the daily email with overdue tasks means I can act on it straight away.
+ The shorter digest is the first project email I read all the way through.
=F Let me choose the sections that appear in my morning summary.
+ I really appreciate seeing a link to each task in the daily roundup.
+ The new digest is easy to scan on my phone during the commute.
~ Much clearer summary now, though the completed section can still get pretty long.
+ It’s easier to spot a decision waiting on me in the revised email.
+ Grouping the digest by project has cut down on the morning back and forth.
- I can’t tell which comments need my attention in a long daily email.
+ The weekly summary gives me just enough detail to plan for Monday.
=Q Can I receive the new summary at the start of my own workday?
+ Thank you for moving routine activity below the things I need to do.
`,
  t16: `
= Let me read my assigned tasks on the train with no signal.
-! Our crew can’t open the inspection checklist once they’re inside the building.
= Could we save notes offline and upload them when we’re back at the office?
~ I can see yesterday’s tasks without a connection. I still need to update them.
+ The cached task list came in handy on a flight this week.
= We need a clear indicator for edits waiting to sync.
=Q Can I download a whole project before leaving for a remote site?
- I lost my field notes when the phone went out of coverage.
+ Having my recent boards available in airplane mode is a nice touch.
= Please make attachments available offline for jobs in rural areas.
`,
}

// Standalone observations are intentionally left for the triage queue. Some
// have a plausible home, others could be the first sign of a different issue.
const ungrouped = [
  [
    'Workspace',
    'Usability',
    'shortcuts',
    '- It’s too easy to mark a task complete when I’m trying to expand it with the keyboard.',
  ],
  [
    'Reporting',
    'Feature request',
    'forecasting',
    '= Could you show a projected finish date based on how quickly our backlog is moving?',
  ],
  [
    'Workspace',
    'Praise',
    'comments',
    '+ The little link back to the original comment has saved a lot of context in handovers.',
  ],
  ['Security', 'Question', 'audit log', '= How far back does the audit log go on the team plan?'],
  [
    'Integrations',
    'Feature request',
    'figma',
    '= We’d like a live preview when we paste a Figma link into a brief.',
  ],
  [
    'Other',
    'Praise',
    'support',
    '+ Your support team got our workspace back up before the client call. Thanks for sticking with us.',
  ],
  [
    'Workspace',
    'Bug',
    'sorting',
    '-! Dragging a card to the top sometimes puts it right back where it started.',
  ],
  [
    'Workspace',
    'Usability',
    'accessibility',
    '-! The status icons look identical to me. Could you add a text label alongside the color?',
  ],
  [
    'Notifications',
    'Feature request',
    'mentions',
    '= Let me mention an entire team in a comment when we have a release update.',
  ],
  ['Billing', 'Question', 'invoices', '= Where do I add our tax registration number to future invoices?'],
  [
    'Workspace',
    'Praise',
    'timeline',
    '+ Seeing dependencies on the timeline helped me catch a handoff we’d missed.',
  ],
  [
    'Reporting',
    'Usability',
    'charts',
    '~ It’s great to see our cycle time, though I’m unsure whether it includes weekends.',
  ],
  [
    'Mobile',
    'Feature request',
    'widgets',
    '= A home screen widget with today’s three most urgent tasks would be useful.',
  ],
  [
    'Onboarding',
    'Praise',
    'help center',
    '+ The short video on moving from a spreadsheet made onboarding the team much easier.',
  ],
  ['Integrations', 'Bug', 'webhooks', '- We get two webhook events every time a tag is removed.'],
  [
    'Workspace',
    'Question',
    'localization',
    '= Can a teammate use the app in Spanish while everyone else keeps English?',
  ],
  [
    'Other',
    'Praise',
    'support',
    '+ I asked about a missing task and your team even showed me how to avoid it next time.',
  ],
  [
    'Workspace',
    'Usability',
    'files',
    '~ I like the inline file previews. Finding an older version takes a surprising number of clicks.',
  ],
  [
    'Security',
    'Feature request',
    'sessions',
    '= Please let me sign out of all devices from my account page.',
  ],
  [
    'Onboarding',
    'Bug',
    'import',
    '-! Importing an old spreadsheet created a separate project for every row.',
  ],
  [
    'Mobile',
    'Praise',
    'voice notes',
    '+ Dictating a note from my phone is perfect when I’m carrying equipment.',
  ],
  [
    'Reporting',
    'Praise',
    'workload',
    '+ The workload view showed me who could take on a late request without working overtime.',
  ],
  ['Integrations', 'Question', 'api', '= Is there an API endpoint for fetching archived comments?'],
  [
    'Notifications',
    'Usability',
    'reminders',
    '- I only see overdue alerts after I’ve opened the task they’re about.',
  ],
  [
    'Workspace',
    'Feature request',
    'approvals',
    '= Our copy needs two people to sign off before it moves into production.',
  ],
  [
    'Billing',
    'Praise',
    'invoices',
    '+ Our accountant loves being able to download a whole year of invoices at once.',
  ],
  [
    'Workspace',
    'Other',
    'training',
    '= We’re using the boards to run a class project this semester. Happy to share what we learn.',
  ],
  ['Mobile', 'Usability', 'accessibility', '- Larger text on my phone cuts off the button to save a task.'],
  [
    'Workspace',
    'Praise',
    'checklists',
    '+ Folding the finished steps away keeps our long checklists readable.',
  ],
  [
    'Reporting',
    'Feature request',
    'benchmarks',
    '= Can I compare our current sprint to the average of the last six?',
  ],
  [
    'Security',
    'Praise',
    'account recovery',
    '+ Thanks for making it easy to set up a second device for account recovery.',
  ],
]

// The first contacts at the first six accounts lead the recent conversations.
// Reserved domains keep sample contacts away from live mailboxes.
const accounts = [
  [
    'Northstar Labs',
    'Enterprise',
    'Maya Shah,Alex Santos,Grace Evans,Leo Chen,André Costa,Keiko Tanaka,Rowan Bell',
  ],
  ['Brightline', 'Mid-market', 'Daniel Reyes,Meera Joshi,Robyn Grant,Miguel Ruiz,Aisha Ali'],
  ['Fieldstone', 'Mid-market', 'Priya Nair,Jamie Dawson,Marcus Hill,Renée Carter,Felix Schmidt'],
  ['Daybreak Studio', 'SMB', 'Amara Okafor,Sam Woods,Chloe Martin'],
  ['Swiftframe', 'SMB', 'Leo Gardner,Isla Duncan,Rahul Kapoor'],
  ['Hana Park Design', 'Individual', 'Hana Park'],
  [
    'Westbridge Energy',
    'Enterprise',
    'Carmen Diaz,Jacob Weiss,Monica Park,Dinesh Kulkarni,Lena Ortiz,Yara Haddad,Arthur Lewis',
  ],
  ['Kiteworks Studio', 'SMB', 'Toby Morris,Kavya Raj,Rose Clarke'],
  ['Juniper Works', 'Mid-market', 'Vikram Rao,Julia Fischer,Nate Wilson,Tony White,Alina Petrova'],
  [
    'Boreal Freight',
    'Enterprise',
    'David Price,Megan Brooks,Helen Wu,Sandra Allen,James Lambert,Blake Hughes,Nikhil Jain',
  ],
  ['Cloverwood', 'Mid-market', 'Ben Liu,Tom Ford,Eli Ahmed,Joanna Reed,Jack Bailey'],
  [
    'Atlas Grove',
    'Enterprise',
    'Farah Khan,Joon Kim,Jake Wallace,Robin Kim,Lisa Young,Molly Quinn,Zoë Edwards',
  ],
  ['Wavelength Digital', 'SMB', 'Rachel Moore,Gabriel Cruz,Mel Harper'],
  ['Orchard & Vale', 'SMB', 'Abby Chan,Oliver Ellis,Leah Anders'],
  ['Elena Rossi Studio', 'Individual', 'Elena Rossi'],
  [
    'Breakwater Group',
    'Enterprise',
    'Chris Kennedy,Brooke Taylor,Pranav Das,Sofia Vargas,Marc Dupont,Audrey Cole,Lucy Evans',
  ],
  ['Sundial Partners', 'Mid-market', 'Martin Gomez,Nina Cooper,Alana Wright,Hana Ito,Omar Hassan'],
  [
    'Silverpine Health',
    'Enterprise',
    'Holly Foster,Shreya Iyer,Hugo Martin,Jackie Green,Samir Gupta,Kim Ward,Jordan Ford',
  ],
  ['Kiln Collective', 'SMB', 'Jonas Weber,Luis Medina,Ana Carvalho'],
  ['Lighthouse Print', 'SMB', 'Declan Gray,Morgan Cole,Ruby Jones'],
  [
    'Harborline',
    'Enterprise',
    'Beth Turner,Wayne Brooks,Anna Müller,Maria Silva,Isaac King,Ryan James,Manu Sharma',
  ],
  ['Willow Street', 'Mid-market', 'Nora Walker,Clara Lee,Emmett Page,Dean Phillips,Cindy Qin'],
  [
    'Granite Systems',
    'Enterprise',
    'Ibrahim Malik,Diego Martínez,Nia Hill,James Cohen,Arthur Zhang,Reena Singh,Mason Clark',
  ],
  ['Samira Khan Consulting', 'Individual', 'Samira Khan'],
  ['Layer Nine', 'Mid-market', 'Gita Verma,Laura Young,Jason Baker,Santiago León,Olivia Costa'],
  ['Canvas Alley', 'SMB', 'Avery Ross,Ellie Fox,Finn Wood'],
  ['Seven Isles', 'Mid-market', 'Henry Torres,Tina Graham,Ivy Cho,Alan Davis,Neil Shah'],
  ['Rae Morgan Studio', 'Individual', 'Rae Morgan'],
  ['Cedar & Co', 'SMB', 'Nadia Qureshi,Fred Watson,Clare Hunt'],
  [
    'Falcon Bay',
    'Enterprise',
    'Chris Lin,Erik Hansen,Olga Sokolova,Paula White,Max Wright,Vera Domínguez,Asher Blake',
  ],
  ['Opal Robotics', 'Mid-market', 'Charlotte Hall,Anika Patel,Jerome Miller,Katie Bennett,Thomas Baker'],
  [
    'Stillwater Supply',
    'Enterprise',
    'Erin Blake,Quinn Foster,Sonya Myers,Harry Gray,Dev Patel,Fiona Ryan,Arman Shah',
  ],
  ['Paperplane Films', 'SMB', 'Drew Johnson,Imani Brown,Aiko Yamada'],
  ['Open Range', 'Mid-market', 'Terrence Lloyd,Neha Reddy,Matteo Conti,Chloe Quinn,Caleb Wong'],
  [
    'Dune Analytics',
    'Enterprise',
    'Mila Parker,Sarah Wallace,Mikkel Larsen,Manuel Castro,Eric Wong,Ivan Morris,Liz Spencer',
  ],
  ['Highwater Consulting', 'SMB', 'Tara Mehta,Sandra Brooks,Tariq Ali'],
  ['Ember Row', 'Mid-market', 'Chris Kim,Rory Scott,Akira Ito,Samantha Wilson,Anya Kapoor'],
  ['Peter Hay Creative', 'Individual', 'Peter Hay'],
  [
    'Seabright Retail',
    'Enterprise',
    'Caitlin Ross,David Fox,George Ward,Anil Menon,Silvia Flores,Harry Owen,Jack Connor',
  ],
  [
    'Eastbank Logistics',
    'Enterprise',
    'Naya Hill,Marina Torres,Aaron Murphy,Victor Tran,Jasmine Moss,Devon Ellis,Danielle Tran',
  ],
  ['Fern & Field', 'SMB', 'Abdul Noor,Theo Williams,Cleo Evans'],
  ['Goldfinch Press', 'Mid-market', 'Flora White,Ada Shaw,Grace Kim,Ella Singh,Ajay Reddy'],
  ['Rafi Ahmed Design', 'Individual', 'Rafi Ahmed'],
  [
    'Meridian Housing',
    'Enterprise',
    'Noa Levi,Maria Davies,Paul Wong,Silas Clarke,Jorge Diaz,Bailey Cooper,Tyler Wilson',
  ],
  ['Copper Lane', 'Mid-market', 'Alma Torres,Marie Nguyen,Simone Carter,Danielle Reid,Ken Okada'],
  ['Arc & Beam', 'SMB', 'Sean Hayes,Laila Ahmed,Aditya Sen'],
  ['Studio Lila', 'Individual', 'Lila Ho'],
  ['Valleyforge', 'Mid-market', 'Tom Norris,Alisha Lewis,Isabel Pinto,Frank Wang,Nicole Adams'],
  ['Grovepoint', 'Mid-market', 'May Wright,Marcel King,Paul Peters,Mason Cruz,Susan Phillips'],
]

const slug = (s) =>
  s
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
const members = accounts.map(([company, segment, names]) =>
  names.split(',').map((person) => ({
    person,
    company,
    segment,
    email: person.split(' ').map(slug).join('.') + '@' + slug(company) + '.example',
  })),
)
const customers = members.flat()
const latest = [
  ['t1', 'Intercom', 4],
  ['t2', 'Slack', 17],
  ['t4', 'Zendesk', 32],
  ['t9', 'Survey', 58],
  ['t3', 'GitHub', 84],
  ['t12', 'App Store', 127],
]

const sentiments = { '+': 'Positive', '-': 'Negative', '=': 'Neutral', '~': 'Mixed' }
const categories = { Q: 'Question', F: 'Feature request', B: 'Bug', U: 'Usability' }
const extraTags = [
  ['ios', /\b(iphone|ios|ipad)\b/i],
  ['android', /\b(android|pixel|samsung)\b/i],
  ['attachments', /\b(upload\w*|photos?|attach\w*|images?|camera)\b/i],
  ['pdf', /\bpdf\b/i],
  ['spreadsheets', /\b(excel|xlsx|csv|sheets|spreadsheets?)\b/i],
  ['slides', /\b(slides?|decks?|powerpoint|presentation\w*)\b/i],
  ['charts', /\b(charts?|graphs?|widgets?)\b/i],
  ['outlook', /\boutlook\b/i],
  ['google calendar', /google calendar/i],
  ['contractors', /\b(contractors?|freelancers?|vendors?)\b/i],
  ['mentions', /\bmention\w*\b/i],
  ['quiet hours', /\b(mute\w*|quiet|pause|working hours|business hours|vacation|snooze)\b/i],
  ['saml', /\bsaml\b/i],
  ['checklists', /\bchecklists?\b/i],
]

function statement(line, themeId, area, defaultCategory, tag) {
  const [, sign, level, kind, text] = /^([-+=~])([!*]?)([QFBU]?) (.+)$/.exec(line)
  const category = categories[kind] || (sign === '+' ? 'Praise' : defaultCategory)
  const urgency =
    level === '*'
      ? 'Critical'
      : level === '!'
        ? 'High'
        : category === 'Praise' || category === 'Question'
          ? 'Low'
          : 'Medium'
  const tags = [tag]
  for (const [label, pattern] of extraTags) {
    if (!tags.includes(label) && pattern.test(text)) tags.push(label)
  }
  return { themeId, area, category, text, urgency, sentiment: sentiments[sign], tags }
}

// Deterministic selection keeps sample records stable across restarts and
// makes a second installation reproducible without relying on Math.random.
function randomSequence() {
  let x = 0x3197f2ac
  return () => {
    x ^= x << 13
    x ^= x >>> 17
    x ^= x << 5
    return (x >>> 0) / 0x100000000
  }
}

function shuffle(list, random) {
  const result = list.slice()
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    const temp = result[i]
    result[i] = result[j]
    result[j] = temp
  }
  return result
}

function sourceFor(item, random) {
  let roll = random()
  if (item.area === 'Mobile' && !item.tags.includes('android')) {
    if (roll < 0.54) return 'App Store'
    roll = (roll - 0.54) / 0.46
  }
  if (item.sentiment === 'Positive' && roll > 0.62) return 'Survey'
  if (roll < 0.35) return 'Intercom'
  if (roll < 0.57) return 'Slack'
  if (roll < 0.81) return 'Zendesk'
  if (roll < 0.91 && item.area !== 'Billing') return 'GitHub'
  return 'Survey'
}

// Some people return through another channel to report the same problem.
// Keep those quotes separate so that counts of people and mentions differ.
function addReturningCustomers(rows) {
  for (const { theme } of topics) {
    const reports = rows.filter((item) => item.themeId === theme.id)
    const split = Math.floor(reports.length / 2)
    const older = reports.slice(split)
    for (const update of reports.slice(0, Math.floor(reports.length / 5))) {
      const match = older.findLastIndex(
        (item) =>
          item.source !== update.source &&
          item.tags[1] === update.tags[1] &&
          item.sentiment === (theme.id === 't4' ? 'Negative' : update.sentiment),
      )
      if (match < 0) continue
      const [original] = older.splice(match, 1)
      const { person, email, company, segment } = update
      Object.assign(original, { person, email, company, segment })
    }
  }
}

// Relative daily activity, oldest first. Demand varies across the two periods
// so a change in range or selected theme yields a different trend.
const activity = [
  [
    8, 11, 13, 17, 9, 6, 8, 15, 17, 16, 13, 20, 12, 8, 11, 12, 8, 13, 19, 9, 7, 13, 16, 18, 15, 11, 17, 23,
    18, 14,
  ],
  [6, 8, 5, 11, 14, 10, 8, 10, 9, 11, 13, 9, 7, 5, 12, 9, 11, 16, 10, 7, 8, 11, 17, 13, 12, 9, 6, 8, 14, 12],
]

function timestamps(count, period, now, random) {
  // Leave space for the six most recent conversations, even around midnight.
  const cutoff = +now - 135 * 60000
  const days = activity[period].map((weight, i) => {
    const date = new Date(now)
    date.setDate(date.getDate() - (period + 1) * 30 + i + 1)
    const start = date.setHours(6, 0, 0, 0)
    const end = Math.min(cutoff, date.setHours(23, 30, 0, 0))
    return { start, end, weight: weight * Math.max(0, end - start) }
  })
  const total = days.reduce((sum, d) => sum + d.weight, 0)
  let cumulative = 0
  const result = []
  for (const day of days) {
    cumulative += day.weight
    const limit = Math.round((count * cumulative) / total)
    for (let i = result.length; i < limit; i++) {
      result.push(day.start + Math.floor(random() * (day.end - day.start)))
    }
  }
  return result.sort((a, b) => b - a)
}

export function seedData(now = new Date()) {
  const random = randomSequence()
  const themes = topics.map(({ theme }) => ({ ...theme }))
  const featured = []
  const current = []
  const prior = []
  for (const {
    theme: { id, area },
    category,
    tag,
    count,
  } of topics) {
    const records = quotes[id]
      .trim()
      .split('\n')
      .map((line) => statement(line, id, area, category, tag))
    const index = latest.findIndex(([key]) => key === id)
    const featuredPerson = members[index]?.[0]
    const people = shuffle(
      customers.filter((c) => c !== featuredPerson),
      random,
    )
    if (featuredPerson) {
      const [, source, minutes] = latest[index]
      featured[index] = {
        ...records.shift(),
        ...featuredPerson,
        source,
        createdAt: new Date(+now - minutes * 60000).toISOString(),
      }
    }
    // A few customers reported that the recent mobile patch helped. Keep
    // those reports in the current window with the remaining crash reports.
    const ordered = shuffle(records, random)
    if (id === 't4') ordered.sort((a, b) => (b.sentiment === 'Positive') - (a.sentiment === 'Positive'))
    const recentCount = featuredPerson ? count - 1 : count
    ordered.forEach((item, i) => {
      const period = i < recentCount ? current : prior
      period.push({ ...item, ...people[i], source: sourceFor(item, random) })
    })
  }
  const people = shuffle(customers, random)
  ungrouped.forEach(([area, category, tag, line], i) => {
    const item = statement(line, null, area, category, tag)
    const period = i < 18 ? current : prior
    period.push({ ...item, ...people[i], source: sourceFor(item, random) })
  })

  function dated(items, period) {
    const records = shuffle(items, random)
    const dates = timestamps(records.length, period, now, random)
    return records.map((row, i) => ({ ...row, createdAt: new Date(dates[i]).toISOString() }))
  }
  const recent = [...featured, ...dated(current, 0)]
  addReturningCustomers(recent)
  const ordered = [...recent, ...dated(prior, 1)]
  const feedback = ordered.map((row, i) => {
    const reviewed = i >= featured.length && (i >= recent.length || random() > (i < 100 ? 0.62 : 0.18))
    return { id: 'f' + (ordered.length - i), ...row, reviewed }
  })
  return { themes, feedback }
}
