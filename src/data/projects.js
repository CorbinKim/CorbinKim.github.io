/* Selected projects, kept in sync with Corbin_Kim___CV.pdf.
   Each has an illustrative banner (public/img/projects) and a one-line blurb.
   `image` is a path, or {src, srcSet, width, height} for the resized WebP
   copies (<name>-560.webp / <name>-960.webp next to the original). */

const banner = (name, width, height) => ({
  src: `/img/projects/${name}-960.webp`,
  srcSet: `/img/projects/${name}-560.webp 560w, /img/projects/${name}-960.webp 960w`,
  width,
  height
});

export const projects = [
  {
    name: "FALCON",
    image: banner("falcon", 960, 652),
    desc: "Intelligent Open RAN controller design and digital twin integration for UAV-assisted wireless connectivity through AERPAW.",
    links: [{label: "AERPAW", href: "https://aerpaw.org/"}]
  },
  {
    name: "TelcoAgent",
    image: banner("telcoagent", 960, 540),
    desc: "Zero-shot 5G multi-KPM forecasting with 3GPP-grounded explainability.",
    links: [
      {
        label: "GitHub",
        href: "https://github.com/NextG-Wireless-Lab-NC-State/TelcoAgent"
      }
    ]
  },
  {
    name: "O-RAN AIMLFW",
    image: banner("aimlfw", 960, 540),
    desc: "MLOps pipelines and a traffic-forecasting use case for energy-efficient Open RAN.",
    links: [
      {label: "O-RAN SC", href: "https://wiki.o-ran-sc.org/display/AIMLFW"}
    ]
  },
  {
    name: "SKT Energy Saving",
    image: banner("skt-energy", 960, 540),
    desc: "Spatiotemporal traffic forecasting for base-station cell sleeping — energy-saving ROI on SKT's commercial network.",
    links: []
  }
];
