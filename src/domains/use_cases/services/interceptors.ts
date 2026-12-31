import type { Executable } from "@sincpro/client-framework/domains/use_cases/domain/dto";
import type {
  InterceptedRun,
  Interceptor,
} from "@sincpro/client-framework/domains/use_cases/domain/pipeline";
import {
  describeDto,
  passedOn,
} from "@sincpro/client-framework/domains/use_cases/services/dto-keys";

/**
 * `handler` run on `executable`, wrapped by `interceptors` — the first the outermost.
 *
 *     runAround([], service, command, run)              ->  the service's answer
 *     runAround([audit, credit], service, command, run) ->  audit(credit(service))
 *     runAround([<passes another class on>], …)         ->  TypeError, naming both classes
 *
 * 1. Each interceptor gets a `next` bound to the position after it.
 * 2. What reaches `next` must be the DTO the call started with — its class, its generated
 *    identity, or a changed copy of a generated one's data —: the bus routes by it, so another
 *    would be another use case under this one's name.
 * Final: the outermost interceptor's answer — the service's, when none answers by itself.
 */
export function runAround(
  interceptors: readonly Interceptor[],
  handler: (executable: Executable) => Promise<unknown>,
  executable: Executable,
  run: InterceptedRun,
): Promise<unknown> {
  const at = async (position: number, given: Executable): Promise<unknown> => {
    const current = passedOn(given, executable);
    if (current === undefined) {
      throw new TypeError(
        `An interceptor of ${run.useCase} passed on a ${describeDto(given)} where it received a ${describeDto(executable)}`,
      );
    }
    const interceptor = interceptors[position];
    if (interceptor === undefined) return handler(current);
    return interceptor(current, (next) => at(position + 1, next), run);
  };
  return at(0, executable);
}
