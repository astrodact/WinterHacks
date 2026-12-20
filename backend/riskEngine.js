export function calculateRisk({
  scheduledGapMins,
  delayMins,
  bufferMins,
  lastUpdatedMinsAgo = 0,
  backups = [],
}) {
  const isStale = lastUpdatedMinsAgo > 30;
  const freshnessPenalty = isStale ? 15 : 0;

  const slackMins = scheduledGapMins - delayMins - bufferMins - freshnessPenalty;

  let status;
  let message;

  if (slackMins < 0) {
    status = "MISSED";
    message = `Connection likely missed by ${Math.abs(slackMins)} min. Switch to a backup train immediately.`;
  } else if (slackMins <= 15) {
    status = "AT_RISK";
    message = `Tight transfer (${slackMins} min slack). Move quickly to the platform or consider a backup.`;
  } else {
    status = "SAFE";
    message = `Transfer looks safe with ${slackMins} min of buffer remaining.`;
  }

  const confidence = isStale ? "LOW" : "HIGH";
  const freshnessNote = isStale
    ? `Data is stale (${lastUpdatedMinsAgo}m old). Added a 15-min safety penalty.`
    : `Data is fresh (${lastUpdatedMinsAgo}m old).`;

  const nextService = backups.length > 0 ? backups[0] : null;

  return {
    slackMins,
    status,
    confidence,
    freshnessNote,
    message,
    nextService,
    allBackups: backups,
  };
}