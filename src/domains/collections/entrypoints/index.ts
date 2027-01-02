export {
  type Calculated,
  calculated,
  type CalculatedAs,
  type Compared,
  compared,
  growthOf,
  runningOf,
  shareOf,
} from "@sincpro/client-framework/domains/collections/domain/calculated";
export {
  amountOf,
  boxOf,
  calendarDateOf,
  type CatalogBox,
  type CatalogPoint,
  categoriesOf,
  categoryOf,
  dateOf,
  isDayField,
  periodOf,
  pointOf,
  sameValue,
} from "@sincpro/client-framework/domains/collections/domain/catalog";
export {
  type Asking,
  askingOf,
  type CollectionCommand,
  type CollectionCommands,
  type CollectionDefinition,
  type CollectionOpening,
  type CollectionQuestion,
  type CollectionSpec,
  type CollectionTree,
  type CommandsOfMany,
  defineCollection,
  firstQuestion,
  isCollectionDefinition,
  type OpeningQuestion,
  type Ordering,
  type Splitting,
} from "@sincpro/client-framework/domains/collections/domain/collection";
export {
  comparisonOf,
  differenceOf,
  operandOf,
  weightedAverageOf,
} from "@sincpro/client-framework/domains/collections/domain/comparison";
export {
  filterInInstants,
  filterInWallTime,
} from "@sincpro/client-framework/domains/collections/domain/filter-clock";
export {
  type GroupableField,
  groupableOf,
  groupNameOf,
  type GroupWords,
} from "@sincpro/client-framework/domains/collections/domain/group-names";
export {
  areGroups,
  groupKeyOf,
  type GroupPage,
  isGroupedAnswer,
  levelQuestion,
  nextGroups,
  NotGrouped,
  rowsQuestion,
} from "@sincpro/client-framework/domains/collections/domain/groups";
export type {
  Crossing,
  PivotAxes,
  PivotLevels,
  PivotLine,
} from "@sincpro/client-framework/domains/collections/domain/pivot";
export {
  GAP,
  HANDLE_WIDGET,
  handleOf,
  type Move,
  movesFor,
  placed,
  type Reordering,
  reorderingOf,
} from "@sincpro/client-framework/domains/collections/domain/reorder";
export {
  type SavedFilter,
  type SavedLayout,
  type SavedLook,
  type SavedView,
  type SavedViews,
  viewsFrom,
  withInitial,
  withView,
} from "@sincpro/client-framework/domains/collections/domain/saved-views";
export {
  type AllMatching,
  allMatching,
  chosen,
  type ChosenKeys,
  criteriaOf,
  isChosen,
  isEmpty,
  NOTHING_CHOSEN,
  type Selection,
  SelectionTooLarge,
  sizeOf,
  toggled,
} from "@sincpro/client-framework/domains/collections/domain/selection";
export {
  csvOf,
  decimalOf,
  type ExportColumn,
  exportColumnsOf,
} from "@sincpro/client-framework/domains/collections/domain/spreadsheet";
export {
  detailOf,
  fieldTotalOf,
  type Figure,
  figuresOf,
  type Measures,
  measuresOf,
  type PivotMeasures,
  sumsOf,
} from "@sincpro/client-framework/domains/collections/domain/totals";
export {
  type CollectionMeans,
  type CollectionScope,
  CollectionSession,
  type CollectionSnapshot,
  type Paging,
} from "@sincpro/client-framework/domains/collections/services/collection-session";
export {
  type ChosenCall,
  type CollectionCommandRunner,
  type CollectionGesture,
  type CommandOfCollection,
  rehearseOnChosen,
  runOnChosen,
} from "@sincpro/client-framework/domains/collections/services/commands";
export {
  GroupsSession,
  type GroupsSnapshot,
  type GroupsSource,
} from "@sincpro/client-framework/domains/collections/services/groups-session";
export {
  type NameBook,
  nameBook,
  searchedAlone,
} from "@sincpro/client-framework/domains/collections/services/name-book";
export {
  type PivotCall,
  type ReadPivot,
  readPivot,
} from "@sincpro/client-framework/domains/collections/services/pivot";
export {
  exportCollection,
  keysOf,
  readCollection,
  readEveryRow,
  readFirstPage,
  readGroups,
  readMatching,
  TooManyRows,
} from "@sincpro/client-framework/domains/collections/services/reads";
export {
  placeOf,
  stepIn,
  type Trail,
  trailKeyOf,
} from "@sincpro/client-framework/domains/collections/services/trail";
