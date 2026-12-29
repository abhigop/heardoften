# Company profiles and revenue context

Open **Customers → Companies** to connect customer reports to company profiles. Select a company and choose **Add profile** or **Edit company**. You can also add a company before its first report. Editors and administrators maintain profiles. All workspace members can see the amounts, account owners, renewal dates and CRM links. Share a profile internally with **Copy team link**.

## Prepare for a renewal

1. Select **Renewing in 30 days** and sort by **Next renewal**. The window includes today through day 30 in your local calendar.
2. Open a company. Check the renewal date and owner, then review related themes and the **Follow-up** and **Negative** tabs. The page's date and feedback filters also apply to these reports.
3. Open the original report to see the source and follow-up details. The account owner is separate from the person assigned to a theme or report.

Search recognizes company names, aliases, account owners and the underlying feedback. Use **Missing ARR** to find gaps in revenue coverage. Use **My companies** to focus on accounts you own.

## Read the amounts

Annual recurring revenue (ARR) represented by feedback sums the latest known annual amounts for distinct reporting companies. Five reports from one company contribute its amount once. Coverage counts reporting companies with recorded ARR. A recorded zero counts toward coverage. A blank amount stays unknown. Profiles without matching feedback appear in the unfiltered directory and contribute nothing to the feedback total.

Amounts remain separate by currency. **Highest ARR · INR**, for example, ranks companies with INR amounts first. Heard Often does not apply exchange rates. A date filter selects the reports while profile data stays current. A company can appear in multiple themes, so adding theme totals would double count it. The metric describes who reported an issue. It cannot predict churn, losses or future sales.

## Match a CRM export

Choose **Import companies** and download the CSV template. A file can contain up to 500 companies and 3 MB of data. The preview runs in the browser. Verify the new profiles, changed values and ignored columns before importing.

| Column | How to fill it |
| --- | --- |
| company | Required. Use one row per company. Name matching ignores case and extra spaces. |
| aliases | Separate alternate names with a vertical bar. Import adds these to any existing aliases. |
| arr | Use a nonnegative annual amount such as 12000.50, without thousands separators or currency symbols. |
| currency | Use a three-letter currency code such as INR, USD or SAR. Include it with a new amount. Changing currencies requires entering an amount in the new unit. |
| renewalDate | Use YYYY-MM-DD. |
| ownerEmail | Use an active teammate’s workspace email. |
| crmUrl | Provide a full HTTPS link without login details. |

For example, a company that appears as both Orbit Labs and Orbit Research can use one profile.

```csv
company,aliases,arr,currency,renewalDate,ownerEmail,crmUrl
Orbit Labs,Orbit Research,125000,INR,2027-09-30,,https://crm.example/accounts/orbit
```

Blank cells keep existing values. A matching alias updates the existing profile and keeps its primary name. A second profile cannot claim a name already in use. Heard Often preserves original reports and only groups explicitly matched names. Check similarly named companies before adding aliases.

The server validates the whole batch and the profile versions again before saving. If a teammate has edited a company since the preview, refresh the preview and review the changes. An invalid row or stale profile prevents the whole batch from being written. A repeat import with the same values leaves existing records unchanged.

Profiles are maintained manually or by CSV. The CRM link opens the external company page. It does not synchronize data. Sample amounts and renewal dates appear only on fictional profiles in demo mode.
