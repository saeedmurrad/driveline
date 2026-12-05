/**
 * The other 134 rows of the sheet (revision 18, read 5 Dec 2026), in short form: ID, row, area, title, priority,
 * where to run and devices. The full steps and expected result of each case are in the sheet row named.
 */
import type { SheetCase } from './cases';

const WHERE = { L: 'Live site', O: 'Live (look only)', E: 'Local + emulators', C: 'Code / tools' } as const;
const DEV = { A: 'All', PD: 'Phone + desktop', D: 'Desktop', P: 'Phone', I: 'iPhone', T: 'Tablet', D19: 'Desktop 1920+' } as const;

const TABLE = `
3|GEN-02|Site-wide|Header links open the right pages|P1|L|D
4|GEN-03|Site-wide|Phone menu opens, scrolls and closes|P1|L|P
5|GEN-04|Site-wide|Call and WhatsApp buttons in the header|P1|L|PD
6|GEN-05|Site-wide|Footer links work|P2|L|D
7|GEN-06|Site-wide|Footer contact details and opening hours are correct|P1|L|A
8|GEN-07|Site-wide|Cookie notice on a first visit|P2|L|PD
9|GEN-08|Site-wide|No tracking cookies are set|P2|L|D
10|GEN-09|Site-wide|Dark mode switch|P2|L|PD
12|GEN-11|Site-wide|Visitors always get the Prestige design|P2|L|D
13|GEN-12|Site-wide|Unknown address does not break|P2|L|A
14|GEN-13|Site-wide|Back and forward buttons|P2|L|PD
15|GEN-14|Site-wide|No errors in the browser console|P2|L|D
17|HOM-02|Home page|Hero on a phone|P1|L|P
18|HOM-03|Home page|Hero figures come from real data|P1|L|A
19|HOM-04|Home page|Hero buttons|P1|L|A
20|HOM-05|Home page|Quick search|P1|L|A
21|HOM-06|Home page|Car driving across the road band|P3|L|PD
22|HOM-07|Home page|Forecourt filter chips|P1|L|A
23|HOM-08|Home page|Forecourt finance panel|P1|L|A
24|HOM-09|Home page|Free vehicle check band|P1|L|A
25|HOM-10|Home page|Why-us cards and three steps|P3|L|A
26|HOM-11|Home page|Shop by type tiles|P2|L|A
27|HOM-12|Home page|Reviews strip and FAQ|P2|L|A
28|HOM-13|Home page|Premium motion effects|P3|L|D
29|STK-01|Stock list|Cars list loads|P1|L|A
30|STK-02|Stock list|Vans list|P1|L|A
32|STK-04|Stock list|Make, model, fuel and gearbox filters|P1|L|A
33|STK-05|Stock list|Price range filter|P1|L|A
34|STK-06|Stock list|Max per month filter and shareable link|P1|L|A
35|STK-07|Stock list|Engine size and doors filters|P2|L|A
36|STK-08|Stock list|Sort order|P1|L|A
37|STK-09|Stock list|Pages|P2|L|A
38|STK-10|Stock list|No results and Clear filters|P2|L|A
39|STK-11|Stock list|Grid and list view|P3|L|D
40|STK-12|Stock list|Badges on cards|P2|L|A
41|STK-13|Stock list|Card buttons|P2|L|PD
42|STK-14|Stock list|Make pages|P2|L|A
43|CAR-01|Car page|Car page shows the right details|P1|L|A
44|CAR-02|Car page|Photos are complete and branded|P1|L|A
45|CAR-03|Car page|Photo viewer covers the whole screen|P1|L|PD
46|CAR-04|Car page|Photo viewer keyboard and swipe|P2|L|PD
47|CAR-05|Car page|Tabs|P1|L|PD
50|CAR-08|Car page|Same monthly price everywhere|P1|L|A
51|CAR-09|Car page|Running costs|P2|L|A
52|CAR-10|Car page|MOT history tab|P1|L|A
53|CAR-11|Car page|Official records panel|P2|L|A
54|CAR-12|Car page|Will it fit?|P2|L|A
55|CAR-13|Car page|How far are you from us?|P2|L|A
56|CAR-14|Car page|Price card and buttons|P1|L|PD
57|CAR-15|Car page|Pop-ups open and close|P1|O|PD
58|CAR-16|Car page|WhatsApp and Call about this car|P1|L|P
59|CAR-17|Car page|Share and Print|P2|L|PD
60|CAR-18|Car page|Similar and recently viewed cars|P3|L|A
61|CAR-19|Car page|Car with photos still to come|P2|L|A
62|CAR-20|Car page|Van page|P2|L|A
63|CAR-21|Car page|Car that does not exist|P2|L|A
64|CAR-22|Car page|Sold and reserved cars|P3|L|A
65|CAR-23|Car page|Links to official checkers|P3|L|A
67|FRM-02|Forms|Required fields are checked|P1|E|A
68|FRM-03|Forms|Email and phone checks|P1|E|A
69|FRM-04|Forms|Book a test drive|P1|E|PD
70|FRM-05|Forms|Reserve this vehicle|P1|E|A
71|FRM-06|Forms|Live video viewing|P2|E|A
72|FRM-07|Forms|Part exchange from a car page|P1|E|PD
73|FRM-08|Forms|Part exchange photos|P2|E|P
74|FRM-09|Forms|Sell your car valuation|P1|E|A
75|FRM-10|Forms|Finance enquiry|P1|E|A
76|FRM-11|Forms|Contact form|P1|E|A
77|FRM-12|Forms|Find me a car|P2|E|A
78|FRM-13|Forms|Send pressed twice|P2|E|D
79|FRM-14|Forms|Sending with no connection|P2|E|A
80|FRM-15|Forms|Names with accents and long messages|P3|E|D
81|FRM-16|Forms|Forms look right on the live site|P1|O|P
82|FRM-17|Forms|Newsletter checkbox|P3|E|D
83|MOT-01|MOT check|Check a real registration|P1|L|A
84|MOT-02|MOT check|Registration typed in different ways|P2|L|A
86|MOT-04|MOT check|Registration that does not exist|P2|L|A
87|MOT-05|MOT check|Links after a check|P3|L|A
88|MOT-06|MOT check|Look up in the valuation form|P2|O|A
89|MOT-07|MOT check|Lookup service unavailable|P3|E|D
90|SAV-01|Saved & compare|Save a car|P1|L|A
91|SAV-02|Saved & compare|Remove a saved car|P2|L|A
92|SAV-03|Saved & compare|Compare up to three cars|P1|L|A
94|ALR-01|Alerts|Price drop alert|P2|L|D
95|ALR-02|Alerts|New-arrival alert for a search|P2|L|D
96|ALR-03|Alerts|Alerts on iPhone|P2|L|I
97|ALR-04|Alerts|Alert arrives|P2|E|D
98|PAG-01|Other pages|Finance page|P1|L|A
99|PAG-02|Other pages|Warranty page|P2|L|A
100|PAG-03|Other pages|Sell your car page|P2|L|A
101|PAG-04|Other pages|Part exchange page|P2|L|A
102|PAG-05|Other pages|Delivery page|P2|L|A
103|PAG-06|Other pages|FAQ page|P2|L|A
104|PAG-07|Other pages|Reviews page|P2|L|A
105|PAG-08|Other pages|Contact page|P1|L|A
106|PAG-09|Other pages|Legal pages|P2|L|A
107|SCR-01|Screens & browsers|Phone widths|P1|L|P
108|SCR-02|Screens & browsers|Real iPhone in Safari|P1|L|I
109|SCR-03|Screens & browsers|Tablet|P2|L|T
110|SCR-04|Screens & browsers|Showroom monitors (1920 and 2560 wide)|P1|L|D19
111|SCR-05|Screens & browsers|Desktop browsers|P2|L|D
112|ACC-01|Accessibility|Keyboard only|P1|L|D
113|ACC-02|Accessibility|Screen reader|P2|O|I
114|ACC-03|Accessibility|Reduced motion|P2|L|PD
115|ACC-04|Accessibility|Zoom to 200%|P2|L|D
116|ACC-05|Accessibility|Automated check|P2|L|D
117|APP-01|Installable app|Install on Android or a computer|P2|L|PD
118|APP-02|Installable app|Add to Home Screen on iPhone|P2|L|I
119|APP-03|Installable app|Offline|P2|O|P
120|APP-04|Installable app|Updates reach installed copies|P3|L|PD
121|SEO-01|Search & sharing|Page titles and descriptions|P2|L|D
122|SEO-02|Search & sharing|sitemap.xml and robots.txt|P2|L|D
123|SEO-03|Search & sharing|Search Console file still there|P1|L|D
124|SEO-04|Search & sharing|Link previews|P2|L|P
125|SEO-05|Search & sharing|Structured data|P3|L|D
126|SEO-06|Search & sharing|Content is in the page for search engines|P3|L|D
127|SPD-01|Speed|Lighthouse on a phone profile|P2|L|P
128|SPD-02|Speed|Images|P2|L|D
129|SPD-03|Speed|Slow connection|P3|L|P
130|SEC-01|Security & data|Enquiries are private|P1|E|D
131|SEC-02|Security & data|Vehicle check service only answers the site|P2|C|D
132|SEC-03|Security & data|No secret keys in the site|P1|L|D
133|SEC-04|Security & data|Code typed into a form stays text|P2|E|D
134|SEC-05|Security & data|Hub pages need sign-in|P1|O|D
135|HUB-01|Staff hub|Sign-in screen|P1|O|D
136|HUB-02|Staff hub|Staff see new enquiries|P1|E|D
137|HUB-03|Staff hub|Account that is not staff|P1|E|D
138|HUB-04|Staff hub|Enquiry notifications for staff|P2|E|D
139|CON-01|Content & compliance|Finance wording is complete|P1|L|A
141|CON-03|Content & compliance|No real number plates in marketing photos|P1|L|A
142|CON-04|Content & compliance|Was-prices are genuine|P2|C|D
143|CON-05|Content & compliance|Social media icons|P3|L|A
144|CON-06|Content & compliance|Spelling and UK English|P3|L|A
145|CON-07|Content & compliance|Prices and details match the dealer's adverts|P2|L|A
`;

export const MORE: SheetCase[] = TABLE.trim()
  .split('\n')
  .map((line) => {
    const [row, id, area, title, priority, where, dev] = line.split('|');
    return {
      id,
      row: Number(row),
      area,
      title,
      priority: priority as SheetCase['priority'],
      steps: `See the sheet, tab "Test cases", row ${row}.`,
      expected: `See the sheet, tab "Test cases", row ${row}.`,
      setup: 'See the sheet',
      whereToRun: WHERE[where as keyof typeof WHERE],
      devices: DEV[dev as keyof typeof DEV],
    };
  });
