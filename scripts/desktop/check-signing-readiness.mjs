const publicRelease = process.env.ORRBIT_PUBLIC_RELEASE === "true";
const certificate =
  process.env.WIN_CSC_LINK ??
  process.env.CSC_LINK ??
  process.env.WIN_CSC_SHA1 ??
  process.env.CSC_NAME;

if (publicRelease && !certificate) {
  throw new Error(
    "Public Windows release blocked: WIN_CSC_LINK/CSC_LINK or an installed certificate identity is required.",
  );
}

console.log(
  publicRelease
    ? "Public Windows release requested; Authenticode validity will be verified after packaging."
    : "Certificate-free Windows release is allowed; Orrbit manifest and package signatures remain mandatory.",
);
