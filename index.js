import { Browser } from "happy-dom";
import ical from "ical-generator";
import { TZDate } from "@date-fns/tz";
import { addMinutes } from "date-fns";
import fs from "node:fs";

const timezone = "Europe/London";

const today = TZDate.tz(timezone);

function scrapeRuntime(screeningEl) {
  try {
    let match = screeningEl.querySelector("div.whitespace-pre-wrap.mt-2 + div.mt-2 > div:first-child").textContent.match(/Runtime: (\d+) mins/);
    return parseInt(match[1]);
  } catch (e) {
    return undefined;
  }
}

function scrape(page, callback) {
  page.querySelectorAll('a.block[href^="/screening/"]').forEach(screeningEl => {
    try {
      const title = screeningEl.querySelector("p.font-bold.uppercase").textContent.trim();
      const url = screeningEl.href;
      const description = screeningEl.querySelector("div.whitespace-pre-wrap.mt-2")?.innerText;
      const runtime = scrapeRuntime(screeningEl) || 90;
      const dtcol = screeningEl.querySelectorAll("div.md\\:col-span-2.mt-4.md\\:mt-0 > div.font-mono.text-xs.text-gray-500.leading-tight > div");
      const [_date, dom, month] = dtcol[0].textContent.match(/\w+ (\d+)\/(\d+)/);
      const [_time, h, m, am] = dtcol[2].textContent.match(/Film (\d+)(?:[:\.](\d+))?(am|pm)/);
      const soldOut = Array.from(dtcol).some(el => el.textContent.match(/Sold Out/));
      const date = parseInt(dom);
      const monthIdx = parseInt(month) - 1;
      const year = today.getFullYear() + ((monthIdx < today.getMonth() || (monthIdx === today.getMonth() && date < today.getDate())) ? 1 : 0);
      const hour = am == "am" ? parseInt(h) % 12 : (parseInt(h) + (h == "12" ? 0 : 12));
      const minute = parseInt(m || '0');
      const start = new TZDate(year, monthIdx, date, hour, minute, timezone);
      const end = addMinutes(start, runtime);
      callback({ title, start, end, url, description, soldOut });
    } catch (e) {
      console.log({ e, html: screeningEl.innerHTML });
    }
  })
}

async function main() {
  const calendar = ical({
    name: "The Nickel"
  });
  const browser = new Browser({
    settings: {
      disableJavaScriptEvaluation: true,
      disableJavaScriptFileLoading: true,
      disableCSSFileLoading: true,
      disableComputedStyleRendering: true,
      navigation: {
        disableChildPageNavigation: true,
        disableChildFrameNavigation: true,
      },
      fetch: {
        interceptor: {
          // Strip out inline links because sometimes there are links within the show listings,
          // but those entire blocks are already links. And happy-dom gets unhappy about nested links.
          afterAsyncResponse: async ({ request, response, window }) => {
            const html = await response.text();
            return new window.Response(html.replaceAll(/<a(\s+\w+="[^"]*")*>([^<]*)<\/a>/g, match => match[2]));
          }
        }
      }
    }
  });

  const page = browser.newPage();
  await page.goto("https://thenickel.co.uk/");
  await page.waitUntilComplete();

  scrape(page.mainFrame.document, ({title, start, end, url, description, filmUrl, soldOut}) => {
    calendar.createEvent({
      start,
      end,
      timezone,
      url,
      summary: title,
      description: `${soldOut ? "[sold out]\n\n" : ""}${description}`,
      location: {
        title: "The Nickel",
        // address: "117-119 Clerkenwell Road, EC1R 5BY",
        // geo: {
        //   lat: ...,
        //   lon: ...,
        // }
      }
    });
  });

  if (calendar.length() == 0)
    throw new Error("Calendar was empty");

  const dest = process.argv[2] || "out.ics";
  fs.writeFile(dest, calendar.toString(), error => {
    if (error) {
      console.error(error);
    } else {
      console.log(`wrote ${calendar.events().length} events to ${dest}`);
    }
  })

  await browser.close();
}

main();
