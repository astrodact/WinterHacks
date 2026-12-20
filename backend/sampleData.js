export const bufferPresets = {
  solo: 10,
  standard: 20,
  family: 30,
};

export const routes = [
  {
    id: "del-pnbe-hwh",
    label: "Delhi → Patna Jn → Howrah",
    station: "Patna Jn (PNBE)",
    leg1Train: "12310 Rajdhani Express",
    leg2Train: "12304 Poorva Express",
    scheduledGapMins: 75,
    backups: [
      { train: "12394 Sampoorna Kranti", departsInMins: 55, platform: "4" },
      { train: "13006 Amritsar-Howrah Mail", departsInMins: 120, platform: "2" },
      { train: "12334 Vibhuti Express", departsInMins: 195, platform: "6" },
    ],
  },
  {
    id: "lko-cnb-koaa",
    label: "Lucknow → Kanpur Central → Kolkata",
    station: "Kanpur Central (CNB)",
    leg1Train: "12004 Shatabdi Express",
    leg2Train: "12314 Sealdah Rajdhani",
    scheduledGapMins: 60,
    backups: [
      { train: "12302 Howrah Rajdhani", departsInMins: 40, platform: "1" },
      { train: "12382 Poorva Express", departsInMins: 110, platform: "5" },
    ],
  },
  {
    id: "del-pryj-bsb",
    label: "Delhi → Prayagraj → Varanasi",
    station: "Prayagraj Jn (PRYJ)",
    leg1Train: "12418 Prayagraj Express",
    leg2Train: "22436 Vande Bharat Express",
    scheduledGapMins: 50,
    backups: [
      { train: "12560 Shiv Ganga Express", departsInMins: 65, platform: "3" },
      { train: "15003 Chauri Chaura Express", departsInMins: 140, platform: "7" },
    ],
  },
  {
    id: "asr-ndls-agc",
    label: "Amritsar → New Delhi → Agra",
    station: "New Delhi (NDLS)",
    leg1Train: "12030 Swarna Shatabdi",
    leg2Train: "12050 Gatimaan Express",
    scheduledGapMins: 65,
    backups: [
      { train: "12002 Bhopal Shatabdi", departsInMins: 45, platform: "2" },
      { train: "12952 Mumbai Rajdhani", departsInMins: 130, platform: "3" },
      { train: "12628 Karnataka Express", departsInMins: 210, platform: "8" },
    ],
  },
];