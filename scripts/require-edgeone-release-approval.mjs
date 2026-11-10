if (process.env.ECLIPSAY_EDGEONE_RELEASE_APPROVED !== "1") {
  console.error("ECLIPSAY_RELEASE_NOT_APPROVED: production services must be verified before enabling EdgeOne builds.");
  process.exit(1);
}
