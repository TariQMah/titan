import { PageHeader } from "@/components/site/page-header";
import { LoadingPart } from "@/components/site/skullet";
import { ScopeBarView } from "@/components/stats/board-scope-bar";
import { OverallTable } from "@/components/stats/leaderboard-tables";
import { SAMPLE_OVERALL_ROWS, SAMPLE_SCOPE } from "@/components/stats/samples";

const NO_REGIONS = new Map<string, number>();

/**
 * Two layout touches for the skeleton only: the scope chips' row is a real
 * row from `sm` (the page lets it dissolve into the bar with `sm:contents`,
 * which has no box to measure), and the table rows lose their stripes (a
 * stripe drawn under skeleton blocks reads as a half-painted row).
 */
const SHAPE_FIXES =
	"sm:[&_nav>div]:mx-0 sm:[&_nav>div]:flex sm:[&_nav>div]:gap-1.5 sm:[&_nav>div]:overflow-visible sm:[&_nav>div]:p-0 [&_tbody>tr:nth-child(even)]:bg-transparent";

/**
 * The leaderboard while it loads: the real header, scope bar and table drawn
 * from layout samples, every word and number hidden behind skeleton blocks.
 */
export default function Loading() {
	return (
		<LoadingPart
			className={SHAPE_FIXES}
			id="leaderboards"
			label="Loading the leaderboards"
			loading
		>
			<PageHeader
				description="Top 25 players by score (XP). Level, KDR and battle pass progress."
				title="Leaderboards"
			/>
			<ScopeBarView
				basePath="/leaderboards"
				countries={[]}
				regionPlayers={NO_REGIONS}
				scope={SAMPLE_SCOPE}
			/>
			<OverallTable rows={SAMPLE_OVERALL_ROWS} />
		</LoadingPart>
	);
}
