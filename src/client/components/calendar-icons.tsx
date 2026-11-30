/**
 * Calendar view icons that Heroicons does not have. They are drawn in the
 * Heroicons outline style (24 by 24, 1.5 stroke, round ends) on the same
 * calendar frame as its CalendarIcon, so they sit next to the real ones.
 */

const FRAME = "M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 0 1 2.25-2.25h13.5A2.25 2.25 0 0 1 21 7.5v11.25m-18 0A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75m-18 0v-7.5A2.25 2.25 0 0 1 5.25 9h13.5A2.25 2.25 0 0 1 21 11.25v7.5";

interface IconProps { className?: string; "aria-hidden"?: boolean | "true" | "false" }

function CalendarFrame({ marks, thin, ...props }: IconProps & { marks: string; thin?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" {...props}>
      <path strokeLinecap="round" strokeLinejoin="round" d={`${FRAME}${marks}`} />
      {thin && <path strokeLinecap="round" strokeWidth={1} d={thin} />}
    </svg>
  );
}

/** A calendar with three day marks. */
export function CalendarThreeDayIcon(props: IconProps) {
  return <CalendarFrame {...props} marks="M7.5 12v6M12 12v6M16.5 12v6" />;
}

/** A calendar with seven day marks. The lines are thinner so all seven fit. */
export function CalendarWeekIcon(props: IconProps) {
  return <CalendarFrame {...props} marks="" thin="M6 12v6M8 12v6M10 12v6M12 12v6M14 12v6M16 12v6M18 12v6" />;
}
