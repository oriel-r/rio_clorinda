import IconCheckCircle from "~icons/material-symbols/check-circle-rounded";
import IconError from "~icons/material-symbols/error-rounded";
import IconInfo from "~icons/material-symbols/info-rounded";
import IconWarning from "~icons/material-symbols/warning-rounded";
import IconWaterDrop from "~icons/material-symbols/water-drop-rounded";
import type { FloodStatus } from "../../../../shared/api";

export interface FloodStatusIconProps {
	status: FloodStatus;
	className?: string;
}

export function FloodStatusIcon({
	status,
	className = "size-4 shrink-0",
}: FloodStatusIconProps) {
	switch (status) {
		case "normal":
			return <IconCheckCircle className={className} aria-hidden="true" />;
		case "low":
			return <IconWaterDrop className={className} aria-hidden="true" />;
		case "alert":
			return <IconWarning className={className} aria-hidden="true" />;
		case "evacuation":
			return <IconError className={className} aria-hidden="true" />;
		case "unknown":
			return <IconInfo className={className} aria-hidden="true" />;
	}
}
