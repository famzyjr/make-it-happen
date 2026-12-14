import { Camera, FileText, Image as ImageIcon, Type } from "lucide-react";

// Capture-mode navigation convention shared with the Capture workflow.
// /capture opens the default capture form; /capture?mode=<text|camera|image|pdf>
// asks Capture to preselect that source. Today links to the existing route
// only and implements no capture behaviour itself.
export const CAPTURE_MODES = [
  { mode: "text", label: "Text", description: "Type a quick note.", icon: Type },
  { mode: "camera", label: "Camera", description: "Snap something now.", icon: Camera },
  { mode: "image", label: "Image", description: "Upload a photo.", icon: ImageIcon },
  { mode: "pdf", label: "PDF", description: "Extract from a file.", icon: FileText },
];

export function capturePath(mode) {
  return mode ? `/capture?mode=${mode}` : "/capture";
}
