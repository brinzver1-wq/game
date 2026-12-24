/** The page about data, with what is different in the preview said first. */
import Page from '@/app/privacy/page';
import { Notice } from '@/components/ui';

export default async function Privacy() {
  return <><div className="page" style={{ maxWidth: 820, paddingTop: 104, paddingBottom: 0 }}><Notice><b>This preview has no server.</b> Your body, photos and try-ons are stored only in this browser, the 3D engine runs on your device, and no cookie is set. Data past its date is deleted the next time you open the preview. Everything below describes the installed app.</Notice></div><div style={{ marginTop: -64 }}>{await Page()}</div></>;
}
