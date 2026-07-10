import { splitTextWithUrls } from "@orrbit/shared";
import { ExternalLink } from "./ExternalLink.js";

interface LinkifiedTextProps {
  text: string;
  keyPrefix: string;
}

export function LinkifiedText({ text, keyPrefix }: LinkifiedTextProps) {
  return (
    <>
      {splitTextWithUrls(text).map((part, index) =>
        part.type === "url" ? (
          <ExternalLink key={`${keyPrefix}-url-${index}`} href={part.value} />
        ) : (
          <span key={`${keyPrefix}-text-${index}`}>{part.value}</span>
        ),
      )}
    </>
  );
}
