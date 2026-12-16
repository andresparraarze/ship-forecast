// Storm fronts: release work waiting on another team's ticket, with that team's
// chance of finishing it in time and what the wait costs the release.
import { describeFront, describeFrontCost } from '@engine/narrate';
import type { Forecast } from '@engine/forecast';

export function Fronts({ forecast, releaseName }: { forecast: Forecast; releaseName: string }) {
  if (forecast.fronts.length === 0) return null;
  const teams = [...new Set(forecast.fronts.map((f) => f.projectName))];
  const cost = describeFrontCost(forecast, releaseName);
  return (
    <section className="fronts" aria-labelledby="fronts-title">
      <FrontLine />
      <div>
        <h2 className="fronts__title" id="fronts-title">
          Storm front from {teams.length === 1 ? teams[0] : teams.slice(0, -1).join(', ') + ' and ' + teams[teams.length - 1]}
        </h2>
        {forecast.fronts.map((f) => (
          <p key={f.key} className="fronts__text">
            {describeFront(f, forecast.start)}
          </p>
        ))}
        {cost && <p className="fronts__cost">{cost}</p>}
      </div>
    </section>
  );
}

/** The weather-map symbol for a front: a line with triangles on the side it moves toward. */
function FrontLine() {
  return (
    <svg className="fronts__line" viewBox="0 0 16 64" aria-hidden="true">
      <path className="fronts__stroke" d="M4 0 V64" />
      {[4, 24, 44].map((y) => (
        <path key={y} className="fronts__barb" d={`M4 ${y} L13 ${y + 7} L4 ${y + 14} Z`} />
      ))}
    </svg>
  );
}
