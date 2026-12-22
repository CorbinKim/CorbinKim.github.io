// schema.org data (JSON-LD) about the site and its author, for the home page.
// Posts point at the same Person through its @id (see postPage in site-feeds.js).
// Everything here is already on the page (src/data/*); the email address is left
// out on purpose.
import {researchInterests, site, social} from "../src/data/site.js";

/** The author's @id: one identity shared by the home page and every post. */
export const personId = siteUrl => `${siteUrl}/#person`;

export function homeJsonLd(siteUrl = site.url) {
  const url = `${siteUrl}/`;
  const university = {
    "@type": "CollegeOrUniversity",
    name: "NC State University"
  };
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        "@id": `${siteUrl}/#website`,
        url,
        name: site.name,
        description: site.tagline,
        inLanguage: "en",
        author: {"@id": personId(siteUrl)}
      },
      {
        "@type": "Person",
        "@id": personId(siteUrl),
        name: site.name,
        url,
        image: `${siteUrl}/profile.png`,
        jobTitle: "Ph.D. Student",
        affiliation: [
          university,
          {
            "@type": "ResearchOrganization",
            name: "NextG Wireless Lab",
            parentOrganization: university
          }
        ],
        alumniOf: {
          "@type": "CollegeOrUniversity",
          name: "Kyung Hee University"
        },
        knowsAbout: researchInterests.map(r => r.name),
        sameAs: social.map(s => s.href).filter(h => /^https?:/.test(h))
      }
    ]
  };
}
