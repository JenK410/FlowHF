"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type CSSProperties,
  type FormEvent,
  type SetStateAction,
} from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import { calculateNutritionTargets, nutritionActivityKey } from "../lib/nutrition-domain.mjs";
import { containDialog } from "../lib/dialog-focus.mjs";
import {numericErrorAttributes} from '../lib/accessibility-state.mjs';
import {clearFlowDeviceData,DEVICE_CLEAR_DESCRIPTION} from '../lib/device-privacy.mjs';
import {createMediaLifetime,confirmExternalMedia} from '../lib/media-lifetime.mjs';
import { SESSION_LENGTHS, exerciseArea, estimateWorkoutSeconds, personalizeExercises } from "../lib/workout-personalization.mjs";
import { ingredientCategory, isFlavorIngredient, normalizeIngredient } from "../lib/ingredient-taxonomy.mjs";
import { scaleIngredientLine } from "../lib/ingredient-quantity.mjs";
import { hasAttributedRecipeSource, measuredIngredientCount, recipeCanEnterPlan, recipeCompleteness } from "../lib/recipe-completeness.mjs";
import { elapsedActiveSeconds, evaluateGpsSample, formatPace, metersBetween, metersPerSecondToSpeed, metersToDistance } from "../lib/outdoor-tracker.mjs";
import { buildGroceryBasket, priceGroceryBasket, groceryIsChecked, toggleGroceryChecked } from "../lib/grocery-basket.mjs";
import {estimateGroceryBasket} from "../lib/grocery-planning-estimate.mjs";
import { normalizeRecipeMetadata, parseRecipeYield, resolveRecipeIdentity, captureScheduledRecipeSources } from "../lib/recipe-metadata.mjs";
import { createWorkoutClock, tickWorkoutClock, pauseWorkoutClock, changeWorkoutClockPhase, workoutClockRemaining, adjustWorkoutClock, workoutClockDraft, canRestoreWorkoutDraft } from "../lib/workout-clock.mjs";
import { decodeRecipeDiscovery, decodeStoreDiscovery } from "../lib/discovery-contracts.mjs";
import { restrictionProfileFromState, validateRecipe } from "../lib/recipe-restrictions.mjs";
import { addRecipeToMealSchedule, fitsMealSlot as mealFitsSlot, ingredientKey, inspectMealSchedule, recipeApplianceCompatible, recipeMealPeriod, recipeUsesOnlyPantry, swapRecipeInSchedule } from "../lib/meal-actions.mjs";
import { setTargetMet, workoutTargetsMet, appendCompletedSession } from "../lib/workout-completion.mjs";
import { replaceWorkoutRecord, selectedWorkoutRecord, workoutRecordKey } from "../lib/workout-records.mjs";
import { projectWorkoutHistory } from "../lib/workout-history.mjs";
import { preserveWorkoutHistory, preserveCheckinHistory, preserveWorkoutFeedback, localDayForTimestamp, checkinRecordDay, validateNewCheckin } from "../lib/history-preservation.mjs";
import { exerciseIdentity, substitutionChoices, substituteExercise } from "../lib/workout-substitutions.mjs";
import { MEASUREMENT_KINDS, normalizedMetric, appendMetricRecord, projectMetricHistory, weeklyFlowReview } from "../lib/progress-records.mjs";
import {projectOutdoorProgress,upsertOutdoorRecord,verifiedRouteSeconds} from "../lib/outdoor-progress.mjs";
import {calculateHydrationTarget,hydrationDisplay,millilitersFrom,projectHydrationDay,validateHydrationEntry} from "../lib/hydration-tracker.mjs";
import {WORKOUT_RATINGS,WORKOUT_FRICTION,validateWorkoutFeedback,projectWorkoutFeedback} from "../lib/workout-feedback.mjs";
import {performanceExerciseId,adaptationProfile,adaptationLocks} from "../lib/workout-adaptation.mjs";
import {normalizeAccountFrame,createAccountFrameGuard,ownedAccountWrite,requestIdentityMatches,createMediaURLPool} from "../lib/account-frame.mjs";
import {accountEnvelope,createAccountSaveQueue,safeAccountReplay} from '../lib/account-revision.mjs';
import {persistedAccountState} from '../lib/account-state.mjs';
import {DAY_SCENARIOS,addCivilDays,baseWorkoutForDay,appendDayEvent,resolveDayEvent,workoutOverlay,selectedDayWorkout,mealOverlay,repeatedDaySuggestion,activeDayEvents} from "../lib/day-adaptation.mjs";
import {MEAL_PERIODS,declaredMealPeriods,reviewedCatalogPeriods,confirmRecipePeriod} from "../lib/meal-periods.mjs";
import MealSavings from './components/MealSavings';
import {mealSavingsHomeCue,confirmWrittenScheduleSources} from '../lib/meal-savings-account.mjs';
import {entitlementProjection,billingCallbackIsCurrent} from '../lib/billing-lifecycle.mjs';
import {
  constrainExerciseNamesForMobility,
  mobilityPlanLabel,
  mobilitySupportForExercise,
} from "../lib/workout-mobility.mjs";
import {
  validateMedicalNutrition,
  validatePlanSafety,
  validateWeight,
  CUSTOM_MACRO_BOUNDS,
} from "../lib/plan-safety.mjs";
import {
  accountBootstrapView,
  hasCheckinForDay,
} from "../lib/account-state.mjs";

const premiumFetch = async (
  input: RequestInfo | URL,
  init: RequestInit = {},
) => {
  const requestWithToken = async (token?: string | null) => {
    const headers = new Headers(init.headers);
    if (token) headers.set("authorization", `Bearer ${token}`);
    else headers.delete("authorization");
    return fetch(input, { ...init, headers });
  };
  if (!supabase) return requestWithToken(null);
  const session = (await supabase.auth.getSession()).data.session;
  const expectedUser=new Headers(init.headers).get('x-flowhf-expected-user');
  if(!requestIdentityMatches(expectedUser,session?.user.id))
    return Response.json({error:'The signed-in account changed. Retry from your current account.'},{status:409});
  let response = await requestWithToken(session?.access_token);
  if (response.status !== 401 || !session?.refresh_token) return response;

  // A persisted browser session can outlive a rotated or revoked access JWT.
  // Refresh once through Supabase, then let the server verify the replacement.
  // A genuinely invalid session remains a 401 and is never granted access.
  const refreshed = await supabase.auth.refreshSession({
    refresh_token: session.refresh_token,
  });
  const refreshedToken = refreshed.data.session?.access_token;
  if(!requestIdentityMatches(expectedUser,refreshed.data.session?.user.id))
    return Response.json({error:'The signed-in account changed. Retry from your current account.'},{status:409});
  if (refreshed.error || !refreshedToken) return response;
  response = await requestWithToken(refreshedToken);
  return response;
};

const ANALYTICS_VERSION="flowhf-web-130";
const analyticsAnonymousId=()=>{
 if(typeof window==='undefined') return 'server';
 const key='flowhf:analytics-id',existing=localStorage.getItem(key);
 if(existing&&/^[A-Za-z0-9:_-]{8,100}$/.test(existing)) return existing;
 const created=`visitor:${crypto.randomUUID()}`;localStorage.setItem(key,created);return created;
};
const analyticsAttribution=()=>{
 if(typeof window==='undefined') return {source:'direct',campaign:'none'};
 const key='flowhf:analytics-attribution';
 try {
  const saved=JSON.parse(localStorage.getItem(key)||'null');
  if(saved&&typeof saved.source==='string'&&typeof saved.campaign==='string') return saved;
 } catch { /* Replace malformed device-only attribution. */ }
 const params=new URLSearchParams(location.search),clean=(value:string,max:number)=>value.replace(/[^A-Za-z0-9:_-]/g,'_').slice(0,max);
 const attribution={source:clean(params.get('utm_source')||params.get('ref')||'direct',100),campaign:clean(params.get('utm_campaign')||'none',120)};
 localStorage.setItem(key,JSON.stringify(attribution));
 return attribution;
};
const trackProductEvent=async(name:string,metadata:Record<string,string|number>={})=>{
 try {
  if(typeof window==='undefined') return;
  const {source,campaign}=analyticsAttribution();
  const session=supabase?(await supabase.auth.getSession()).data.session:null,headers:Record<string,string>={'content-type':'application/json'};
  if(session?.access_token) headers.authorization=`Bearer ${session.access_token}`;
  await fetch('/api/analytics/event',{method:'POST',headers,keepalive:true,body:JSON.stringify({id:`event:${crypto.randomUUID()}`,name,anonymousId:analyticsAnonymousId(),appVersion:ANALYTICS_VERSION,occurredAt:new Date().toISOString(),acquisitionSource:source,campaign,deviceClass:innerWidth<600?'mobile':innerWidth<1000?'tablet':'desktop',metadata})});
 } catch { /* Analytics never blocks the customer journey. */ }
};

type Screen =
  | "home"
  | "builder"
  | "custom-workout"
  | "subscribe"
  | "plan"
  | "meals"
  | "workout"
  | "run"
  | "progress"
  | "profile";
type Exercise = {
  exerciseId?: string | null;
  name: string;
  reps?: number;
  seconds?: number;
  sets: number;
  rest: number;
  target: string;
  why: string;
  side?: string;
  cue: string;
  equipment: string;
  modification: string;
  mobilitySupport: string[];
};

const optionalNumber = (value: string) =>
  value === "" ? undefined : Number(value);
type Workout = {
  baseWorkoutId?:string;
  dayAdaptationId?:string;
  id?: string;
  title: string;
  focus: string;
  duration: number;
  exercises: Exercise[];
};
type ExercisePerformance = {
  exerciseId?: string | null;
  exerciseName: string;
  exerciseIndex: number;
  side?: string;
  reps: number;
  seconds?: number;
  setNumber: number;
  originalTargetSeconds?: number; selectedTargetSeconds?: number;
  recordedAt: string;
};
type WorkoutSession = {
  id: string;
  workoutId: string;
  workoutTitle: string;
  startedAt: string;
  completedAt: string;
  activeSeconds: number;
  status: "completed";
  performances: ExercisePerformance[];
};
type PartialWorkout = {
  workoutSnapshot?:Workout;
  id: string;
  workoutId: string;
  workoutTitle: string;
  startedAt: string;
  activeSeconds: number;
  movementSeconds?: number;
  originalTargetSeconds?: number; selectedTargetSeconds?: number;
  autoProgress?: boolean;
  exerciseIndex: number;
  setNumber: number;
  repsCompleted: number;
  resting: boolean;
  timeRemaining: number;
  performances: ExercisePerformance[];
};
type HouseholdMember = {
  name: string;
  ageGroup: "Adult" | "Child";
  likes: string;
  dislikes: string;
  allergies: string;
  eatingStyle?: string;
  religiousRules?: string[];
  medicalRestrictions?: string[];
  absoluteDislikes?: string[];
};
type OffPlanMeal = {
  id: string;
  date: string;
  name: string;
  ingredients: string;
  servings: number;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  source: "flow-estimate" | "label";
  notes?: string;
};
type RecipeSafetyComponents = {
  allergens?: string[]; required?: string[];
  nutritionBasis?: string; nutritionDataSource?: string; nutritionServingSize?: string;
  nutritionKnown?: string[];
  prepMinutesKnown?: boolean; cookMinutesKnown?: boolean;
  videoMatchVerified?: boolean; videoRecipeId?: string;
  fiber?: number; sodium?: number; potassium?: number;
  sauces?: string[]; marinades?: string[]; seasonings?: string[];
  garnishes?: string[]; toppings?: string[]; optional?: string[];
  substitutions?: string[]; groceryItems?: string[];
};
type UserRecipe = {
  mealPeriods?: string[]; mealPeriodSource?: string;
  id: string;
  title: string;
  diet: string;
  image?: string;
  ingredients: string[];
  instructions: string[];
  servings: number;
  prepMinutes: number;
  cookMinutes: number;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  creator?: string;
  sourceUrl?: string;
  imported?: boolean;
} & RecipeSafetyComponents;
type RecipeCardData = {
  mealPeriods?: string[]; mealPeriodSource?: string;
  ingredients: string[];
  instructions: string[];
  cookingGuides: string[];
  servings: number;
  prepMinutes: number;
  cookMinutes: number;
  caloriesEstimate: number;
  proteinEstimate: number;
  flavor: string;
  videoId: string;
  imageUrl?: string;
  sourceLabel: string;
  sourceUrl: string;
};
type StoreModel = {
  name: string;
  note: string;
  url: string;
  shop: string;
  address?: string;
  distance?: number;
  mapUrl?: string;
  osmId?: string;
};
type LiveVideoRecipe = {
  mealPeriods?: string[]; mealPeriodSource?: string;
  allergens?: string[]; required?: string[];
  nutritionKnown?: string[];
  nutritionBasis?: string; nutritionDataSource?: string; nutritionServingSize?: string;
  prepMinutes?: number; cookMinutes?: number; totalMinutes?: number;
  prepMinutesKnown?: boolean; cookMinutesKnown?: boolean;
  videoMatchVerified?: boolean; videoRecipeId?: string;
  fiber?: number; sodium?: number; potassium?: number;
  id: string;
  title: string;
  category: string;
  cuisine: string;
  image: string;
  videoId: string;
  videoUrl: string;
  sourceUrl: string;
  ingredients: string[];
  ingredientNames: string[];
  instructions: string[];
  tags: string[];
  creator?: string;
  viewCount?: number;
  publishedAt?: string;
  servings?: number;
  calories?: number;
  protein?: number;
  carbs?: number;
  fat?: number;
  matchType?: "exact" | "close" | "broad";
  sauces?: string[];
  marinades?: string[];
  seasonings?: string[];
  garnishes?: string[];
  toppings?: string[];
  optional?: string[];
  substitutions?: string[];
  groceryItems?: string[];
};
type KitchenDetection = {
  name: string;
  brand?: string;
  quantity?: string;
  location?: string;
  confidence: "high" | "medium" | "low";
  partial: boolean;
  evidence?: string;
  visibleText?: string;
};
type OutdoorActivity = "Run" | "Jog" | "Walk" | "Bike ride";
type RoutePoint = { lat: number; lng: number; time: number; accuracy: number; segmentStart?: boolean };
type RunRecord = {
  id: string;
  date: string;
  durationSeconds: number;
  distanceMeters: number;
  averageSpeedMps: number;
  activity?: OutdoorActivity;
  route?: RoutePoint[];
  status?: "completed" | "unfinished";
};
type HydrationTarget = {milliliters:number;source:"flow-estimate"|"clinician";exerciseMinutes:number;climate:"typical"|"hot";updatedAt:string};
type HydrationEntry = {id:string;date:string;localDay:string;timeZone:string;milliliters:number};
type WearableConnection = {
  id: string;
  name: string;
  provider: string;
  connectedAt: string;
  status: "paired" | "setup-needed";
};
type BillingReceipt = {
  paid: boolean;
  status: string;
  customerEmail?: string | null;
  amountTotal: number | null;
  currency: string | null;
  mode?: 'test' | 'live';
  invoiceNumber?: string | null;
  hostedInvoiceUrl?: string | null;
  invoicePdf?: string | null;
};
type MealPrefs = {
  dietPattern?:
    | "Omnivore"
    | "Flexitarian"
    | "Carnivore"
    | "Carnivore + fruit"
    | "Vegetarian"
    | "Lacto-vegetarian"
    | "Ovo-vegetarian"
    | "Lacto-ovo vegetarian"
    | "Vegan"
    | "Whole-food plant-based"
    | "Pescatarian"
    | "Mediterranean"
    | "Paleo"
    | "Keto"
    | "Low-carbohydrate"
    | "High-protein"
    | "Balanced"
    | "Custom";
  religiousRules?: string[];
  medicalRestrictions?: string[];
  clinicianNutritionGuidance?: string;
  customDietRule?: string;
  likes: string[];
  dislikes: string[];
  extrasLiked: string;
  extrasDisliked: string;
  health: string;
  allergies: string;
  style: string;
  mealsPerDay: number;
  pantry?: string;
  seasonings?: string;
  mealIdeas?: string;
  seasons?: boolean | null;
  learnSpices?: boolean;
  flavorStyles?: string[];
  weight?: number;
  weightUnit?: "lb" | "kg";
  macroGoal?: "lose" | "maintain" | "gain";
  macroApproach?: "guided" | "high-protein" | "lower-carb" | "keto" | "custom";
  goalWeight?: number;
  age?: number;
  height?: number;
  heightUnit?: "in" | "cm";
  workActivity?: "seated" | "standing" | "light-labor" | "manual-labor";
  exerciseActivity?: "none" | "light" | "moderate" | "hard";
  bodyComposition?:
    "average" | "lower-muscle" | "high-muscle" | "prefer-not-to-say";
  waist?: number;
  waistUnit?: "in" | "cm";
  mobilityLevel?:
    "Full mobility" | "Some limitations" | "Chair preferred" | "Bed-based";
  pregnancyStatus?:
    "Not applicable" | "Pregnant" | "Postpartum" | "Prefer not to say";
  movementsToAvoid?: string;
  targetDate?: string;
  customProtein?: number;
  customCarbs?: number;
  customFat?: number;
  moneySaver?: boolean;
  weeklyBudget?: number|null;
  mealKeepLocks?: string[];
  mealBatchGroups?: unknown[];
  pantryOnly?: boolean;
  groceryStore?: string;
  locationChoice?: "location" | "store";
  coordinates?: { latitude: number; longitude: number; accuracy?: number };
  manualLocation?: string;
  householdAdults?: number;
  householdChildren?: number;
  householdSameTastes?: boolean;
  householdMembers?: HouseholdMember[];
  appliances?: string[];
  sweetTreat?: boolean;
  maxRepeatsPerWeek?: number;
  repeatPreference?:
    "Variety first" | "Some leftovers" | "Meal prep and repeat";
  breakfastPreference?: "Breakfast foods" | "Any food";
  mealSchedule?: string[][];
  mealRecipeIds?: Record<string, string>;
  addedRecipes?: LiveVideoRecipe[];
  mealGroceryOverrides?: { day: number; slot: number; recipeId: string }[];
  groceryScope?: { kind: string; recipeId?: string };
  groceryChecked?: string[];
  favoriteStores?: string[];
  favoriteRecipeIds?: string[];
};
type DayAdaptationEvent={id:string;ownerId:string;type:string;action:string;subsystem:string;timestamp:string;timeZone:string;from:string;through:string;mode:"temporary";originalRef:string|null;adaptedRef:string;resolved:boolean;resolvedAt?:string;note?:string;minutes?:number;mealSlot?:number;mealName?:string;environments?:string[];targetDay?:string;recipeId?:string};
type Saved = {
  mealSavingsLeftovers?: {id:string;ownerId:string;recipeId:string;recipeFingerprint:string;originMealId:string;createdAt:string;expiresAt?:string;servings:number|null;status:string}[];
  dayAdaptations?:DayAdaptationEvent[];
  profileId?: string;
  sessionId?: string;
  name?: string;
  accountEmail?: string;
  accountCreated?: boolean;
  onboarded: boolean;
  onboardingCompleted?: boolean;
  onboardingStep?: number;
  goal: string;
  environments: string[];
  activity: string;
  experience: string;
  sessionLength?: string;
  sex?: "Woman" | "Man" | "Prefer not to say";
  days: number;
  happiness: number;
  completed: number;
  minutes: number;
  streak: number;
  checkins: { id?:string; date: string; score: number; energy: number; localDay?:string; timeZone?:string; notes?:string; strength?:number;balance?:number;mobility?:number;difficulty?:number }[];
  weightHistory?: BodyMetricRecord[] | null;
  measurementHistory?: BodyMetricRecord[] | null;
  workoutFeedback?: WorkoutFeedbackRecord[];
  workoutFeedbackReview?: {source:string;reason:string;sourceId:string|null;rawJson:string}[];
  workoutLocks?: string[];
  exerciseLocks?: Record<string,string[]>;
  plan: Workout[];
  activeWorkoutId?: string;
  workoutSessions?: WorkoutSession[];
  workoutHistoryReview?: {source:string;reason:string;sourceId:string|null;rawJson:string}[];
  checkinHistoryReview?: {source:string;reason:string;sourceId:string|null;rawJson:string}[];
  partialWorkout?: PartialWorkout;
  asymmetryEnabled?: boolean;
  mealPrefs?: MealPrefs;
  offPlanMeals?: OffPlanMeal[];
  userRecipes?: UserRecipe[];
  runs?: RunRecord[];
  hydrationTarget?: HydrationTarget;
  hydrationEntries?: HydrationEntry[];
  wearables?: WearableConnection[];
  lastReceipt?: BillingReceipt;
  goalStyle?: "happiness" | "date";
  voiceAnnouncements?: boolean;
  autoRestProgression?: boolean;
  bodyAreas?: string[];
  bodyReviewNotes?: string;
  resultsGenerated?: boolean;
  subscriptionStatus?:
    "none" | "pending" | "active" | "past_due" | "canceled" | "expired";
  subscriptionTier?: "flowhf-monthly";
  subscriptionAccess?: "free" | "paid" | "qa";
  subscriptionCheckedAt?: string;
  subscriptionCurrentPeriodEnd?: string | null;
  subscriptionCancelAtPeriodEnd?: boolean;
  subscriptionCancelAt?: string | null;
  privacyConsent?: boolean;
};

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};
const kitchenApplianceOptions = [
  "Stove / cooktop",
  "Oven",
  "Microwave",
  "Air fryer",
  "Toaster oven",
  "Slow cooker / Crock-Pot",
  "Instant Pot / pressure cooker",
  "Ninja Foodi",
  "Ninja Creami",
  "Blender",
  "Immersion blender",
  "Food processor",
  "Stand mixer",
  "Hand mixer",
  "Rice cooker",
  "Electric griddle",
  "Waffle maker",
  "Panini press",
  "Indoor grill",
  "Outdoor grill",
  "Smoker",
  "Sous vide cooker",
  "Electric kettle",
  "Juicer",
  "Dehydrator",
  "Bread machine",
  "Ice cream maker",
  "Refrigerator",
  "Freezer",
  "Skillet / frying pan",
  "Saucepans / pots",
  "Sheet pans",
  "Baking dishes",
  "Muffin tin",
];
const isSeasoningIngredient = isFlavorIngredient;
const prepareKitchenImage = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error(`Could not open ${file.name}.`));
      image.onload = () => {
        // Preserve small and partially cropped package text. Resolution is
        // favored over aggressive JPEG compression, while the server still
        // enforces a strict per-image payload ceiling.
        const scale = Math.min(1, 2600 / Math.max(image.width, image.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        canvas
          .getContext("2d")
          ?.drawImage(image, 0, 0, canvas.width, canvas.height);
        let quality = 0.92;
        let encoded = canvas.toDataURL("image/jpeg", quality);
        while (encoded.length > 1_900_000 && quality > 0.6) {
          quality -= 0.08;
          encoded = canvas.toDataURL("image/jpeg", quality);
        }
        resolve(encoded);
      };
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
const analyzeKitchenFiles = async (files: File[], expectedUser: string) => {
  if(!confirmExternalMedia((message:string)=>window.confirm(message))) throw new Error('Analysis cancelled. No photos were sent.');
  const images = await Promise.all(files.slice(0, 8).map(prepareKitchenImage));
  const response = await premiumFetch("/api/kitchen/analyze", {
    method: "POST",
    headers: { "content-type": "application/json", "x-flowhf-expected-user":expectedUser },
    body: JSON.stringify({ images }),
  });
  const result = (await response.json()) as {
    combinedItems?: KitchenDetection[];
    reviewNotes?: string[];
    error?: string;
  };
  if (!response.ok) throw new Error(result.error || "Kitchen analysis failed.");
  return { items: result.combinedItems || [], notes: result.reviewNotes || [] };
};

const demoPlan: Workout[] = ([
  {
    title: "Right Hip + Back Flow",
    focus: "Hip balance · Back strength",
    duration: 32,
    exercises: [
      {
        name: "Forward water walking",
        seconds: 120,
        sets: 1,
        rest: 20,
        target: "Full body warm-up",
        why: "Raises your heart rate gently while the water supports your joints.",
        cue: "Stand tall and drive through the whole foot.",
        equipment: "Pool",
        modification: "Walk slower in shallower water.",
      },
      {
        name: "Right standing hip abduction",
        reps: 12,
        sets: 3,
        rest: 30,
        target: "Right outer hip",
        side: "Right",
        why: "Adds modest extra volume to help rebuild the right hip.",
        cue: "Stay tall; lead with your heel.",
        equipment: "Pool wall",
        modification: "Use a smaller range.",
      },
      {
        name: "Left standing hip abduction",
        reps: 12,
        sets: 2,
        rest: 30,
        target: "Left outer hip",
        side: "Left",
        why: "Maintains strength while the right side catches up.",
        cue: "Keep hips facing forward.",
        equipment: "Pool wall",
        modification: "Use a smaller range.",
      },
      {
        name: "Water rows",
        reps: 15,
        sets: 3,
        rest: 30,
        target: "Upper back · Arms",
        why: "Builds the back and improves upper-body shape and posture.",
        cue: "Pull elbows back and squeeze shoulder blades.",
        equipment: "Water dumbbells optional",
        modification: "Open your hands to reduce resistance.",
      },
      {
        name: "Standing abdominal bracing",
        seconds: 30,
        sets: 3,
        rest: 20,
        target: "Deep core",
        why: "Improves core control and supports a more defined silhouette.",
        cue: "Exhale, then gently tighten around your middle.",
        equipment: "None",
        modification: "Brace for 15 seconds.",
      },
    ],
  },
  {
    title: "Core + Balance Reset",
    focus: "Core control · Stability",
    duration: 24,
    exercises: [
      {
        name: "Backward water walking",
        seconds: 90,
        sets: 1,
        rest: 20,
        target: "Hips · Legs",
        why: "Challenges balance in a low-impact way.",
        cue: "Take small controlled steps.",
        equipment: "Pool",
        modification: "Hold the pool wall.",
      },
      {
        name: "Knee-to-chest marches",
        reps: 16,
        sets: 3,
        rest: 25,
        target: "Core · Hip flexors",
        why: "Builds coordination and standing core strength.",
        cue: "Stay long through your spine.",
        equipment: "Pool",
        modification: "Lift the knee lower.",
      },
      {
        name: "Supported single-leg squat",
        reps: 8,
        sets: 2,
        rest: 35,
        target: "Glutes · Balance",
        side: "Each side",
        why: "Develops side-specific control and confidence.",
        cue: "Sit hips back and keep knee over toes.",
        equipment: "Pool wall",
        modification: "Use a shallow bend.",
      },
      {
        name: "Reverse water fly",
        reps: 12,
        sets: 3,
        rest: 30,
        target: "Upper back",
        why: "Supports back development and open posture.",
        cue: "Keep shoulders down as arms sweep back.",
        equipment: "Water",
        modification: "Move hands closer to the surface.",
      },
    ],
  },
  {
    title: "Glute + Back Progression",
    focus: "Right glute · Lats",
    duration: 34,
    exercises: [
      {
        name: "Diagonal kick-backs",
        reps: 12,
        sets: 3,
        rest: 30,
        target: "Right glute",
        side: "Right",
        why: "Trains the glute through a slightly different angle.",
        cue: "Move from your hip, not your low back.",
        equipment: "Pool wall",
        modification: "Shorten the range.",
      },
      {
        name: "Diagonal kick-backs",
        reps: 12,
        sets: 2,
        rest: 30,
        target: "Left glute",
        side: "Left",
        why: "Maintains balanced movement quality.",
        cue: "Keep your ribs stacked over hips.",
        equipment: "Pool wall",
        modification: "Shorten the range.",
      },
      {
        name: "Water lat pull-downs",
        reps: 15,
        sets: 3,
        rest: 30,
        target: "Lats · Back",
        why: "Builds back strength using water resistance.",
        cue: "Pull elbows toward your pockets.",
        equipment: "Water dumbbells optional",
        modification: "Use open hands.",
      },
      {
        name: "Pool-wall flutter kicks",
        seconds: 30,
        sets: 3,
        rest: 25,
        target: "Glutes · Core",
        why: "Adds conditioning while reinforcing hip extension.",
        cue: "Kick from the hip with soft knees.",
        equipment: "Pool wall",
        modification: "Work for 15 seconds.",
      },
    ],
  },
]).map((workout) => ({
  ...workout,
  exercises: workout.exercises.map((exercise) => ({
    ...exercise,
    mobilitySupport: mobilitySupportForExercise(exercise.name),
  })),
}));

const demoInitial: Saved = {
  onboarded: true,
  goal: "Rebuild my right hip, improve hip balance, build my back, and create more waist definition.",
  environments: ["Water / pool", "Low-impact"],
  activity: "Lightly active",
  experience: "Beginner",
  sex: "Woman",
  days: 3,
  happiness: 7,
  completed: 8,
  minutes: 214,
  streak: 3,
  checkins: [
    { date: "Jul 18", score: 6, energy: 5 },
    { date: "Jul 25", score: 7, energy: 6 },
    { date: "Aug 1", score: 7, energy: 7 },
    { date: "Today", score: 8, energy: 7 },
  ],
  plan: demoPlan,
};
const cleanInitial: Saved = {
  onboarded: false,
  onboardingCompleted: false,
  onboardingStep: 1,
  goal: "",
  environments: [],
  activity: "",
  experience: "",
  days: 0,
  happiness: 0,
  completed: 0,
  minutes: 0,
  streak: 0,
  checkins: [],
  plan: [],
  workoutSessions: [],
  subscriptionStatus: "none",
};

const newPrivateId = (prefix: string) =>
  `${prefix}_${typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}_${Math.random().toString(36).slice(2)}`}`;

const hasActiveSubscription = (data: Saved) =>
  data.subscriptionStatus === "active" &&
  !!data.subscriptionCheckedAt &&
  Date.now() - new Date(data.subscriptionCheckedAt).getTime() < 900000;
const hasMeaningfulSavedData = (saved: Saved | null | undefined) =>
  !!saved &&
  !!(
    saved.accountCreated ||
    saved.onboarded ||
    saved.name ||
    saved.goal?.trim() ||
    saved.mealPrefs ||
    saved.checkins?.length ||
    saved.completed ||
    saved.plan?.length
  );
const readSavedState = (key: string) => {
  try {
    const value = localStorage.getItem(key);
    return value ? (JSON.parse(value) as Saved) : null;
  } catch {
    return null;
  }
};
const pendingSignupKey = "flowhf:pending-signup";
const completedOnboarding = (value: Saved) =>
  value.onboardingCompleted === true || value.onboarded === true;
const normalizeSavedState = (value: Saved): Saved => {
  return normalizeAccountFrame(value,cleanInitial) as Saved;
};

const nav: ReadonlyArray<{ id: Screen; label: string; icon: string; mobile?: string }> = [
  { id: "home", label: "Home", icon: "⌂" },
  { id: "builder", label: "Build My Plan", mobile: "Plan", icon: "✦" },
  { id: "custom-workout", label: "Build a Workout", icon: "＋" },
  { id: "workout", label: "Today", mobile: "Start", icon: "▶" },
  { id: "run", label: "Run Tracker", icon: "↟" },
  { id: "plan", label: "My Plan", icon: "▤" },
  { id: "meals", label: "Meal Plan", icon: "♧" },
  { id: "progress", label: "Progress", icon: "↗" },
  { id: "profile", label: "Profile", icon: "○" },
];
const environments = [
  "Water / pool",
  "Home",
  "Gym",
  "Outdoors",
  "Bed",
  "Chair",
  "Floor",
  "Standing only",
  "Walking",
  "Bodyweight",
  "Resistance bands",
  "Dumbbells",
  "Machines",
  "Pole",
  "Low-impact",
  "Mobility",
  "Stretching",
  "Dance-inspired",
  "Mixed",
];

const visualExerciseNames: Record<string, string[]> = {
  water: [
    "Forward water walking",
    "Backward water walking",
    "Standing hip abduction",
    "Water rows",
    "Water lat pull-downs",
    "Standing abdominal bracing",
    "Pool-wall flutter kicks",
  ],
  bed: [
    "Bed glute bridge",
    "Bed heel slide",
    "Side-lying leg lift on bed",
    "Seated bed march",
  ],
  chair: [
    "Chair sit-to-stand",
    "Seated chair row with band",
    "Chair-supported calf raise",
    "Seated knee extension",
  ],
  gym: [
    "Dumbbell goblet squat",
    "Dumbbell Romanian deadlift",
    "One-arm dumbbell row",
    "Dumbbell shoulder press",
    "Leg press machine",
    "Seated cable row",
    "Lat pull-down machine",
    "Chest press machine",
  ],
  bands: [
    "Resistance-band lateral walk",
    "Band chest press",
    "Band pull-apart",
    "Band glute kick-back",
  ],
  pole: [
    "Beginner pole-supported squat",
    "Pole-supported calf raise",
    "Pole-supported standing balance",
    "Pole walk-around",
  ],
  mobility: [
    "Cat-cow mobility",
    "Child's pose",
    "Hip flexor stretch",
    "Seated hamstring stretch",
    "Standing thoracic rotation",
    "Ankle mobility rock",
    "Wall angel",
  ],
  dance: [
    "Dance side step",
    "Dance knee lift",
    "Low-impact grapevine",
    "Standing overhead reach",
  ],
  floor: [
    "Floor bird dog",
    "Floor dead bug",
    "Floor clamshell",
    "Modified knee push-up",
    "Bodyweight squat",
    "Standing wall push-up",
  ],
};

function exerciseFromName(name: string): Exercise {
  const timed = /walk|stretch|pose|balance|mobility|angel|grapevine/i.test(
    name,
  );
  return {
    name,
    ...(timed ? { seconds: 40 } : { reps: 12 }),
    sets: /stretch|pose/i.test(name) ? 2 : 3,
    rest: 30,
    target: exerciseArea(name),
    why: "Supports your selected goals with controlled, practical movement.",
    cue: "Move slowly, keep a comfortable range, and stop if you feel pain.",
    equipment: /bed/i.test(name)
      ? "Bed"
      : /chair/i.test(name)
        ? "Chair"
        : /pole/i.test(name)
          ? "Stable pole"
          : /dumbbell/i.test(name)
            ? "Dumbbells"
            : /band/i.test(name)
              ? "Resistance band"
              : /machine|cable|lat pull/i.test(name)
                ? "Gym machine"
                : "None",
    modification: "Use a smaller range or fewer repetitions.",
    mobilitySupport: mobilitySupportForExercise(name),
  };
}

function generateVisualPlan(draft: Saved): Workout[] {
  const personalizeForSex = (plan: Workout[]) => {
    if (!draft.sex || draft.sex === "Prefer not to say") return plan;
    const context =
      draft.sex === "Woman"
        ? "Flow also considers female anatomy, comfortable hip positioning, pelvic-floor-friendly breathing, and recovery without assuming those needs are identical for every woman."
        : "Flow also considers male anatomy, comfortable hip and shoulder positioning, controlled mobility, and recovery without assuming those needs are identical for every man.";
    return plan.map((workout) => ({
      ...workout,
      exercises: workout.exercises.map((exercise) => ({
        ...exercise,
        why: `${exercise.why} ${context}`,
        cue: `${exercise.cue} Exhale through the effort and never force your range.`,
      })),
    }));
  };
  const selected = draft.environments;
  const keys = selected.flatMap((x) => {
    if (/water|pool/i.test(x)) return ["water"];
    if (/bed/i.test(x)) return ["bed"];
    if (/chair/i.test(x)) return ["chair"];
    if (/gym|machine|dumbbell/i.test(x)) return ["gym"];
    if (/band/i.test(x)) return ["bands"];
    if (/pole/i.test(x)) return ["pole"];
    if (/mobility|stretch/i.test(x)) return ["mobility"];
    if (/dance/i.test(x)) return ["dance"];
    return ["floor"];
  });
  const environmentNames = [
    ...new Set(
      (keys.length ? keys : ["floor"]).flatMap((k) => visualExerciseNames[k]),
    ),
  ];
  const mobilityLevel = draft.mealPrefs?.mobilityLevel || "Full mobility";
  const names = constrainExerciseNamesForMobility(
    environmentNames,
    mobilityLevel,
  );
  const count = Math.max(2, Math.min(draft.days || 3, 5));
  const asymmetry = explicitAsymmetry(draft);
  return personalizeForSex(
    Array.from({ length: count }, (_, day) => {
      const rotated = [
        ...names.slice(day * 2),
        ...names.slice(0, day * 2),
      ];
      const personalized = personalizeExercises(rotated.map(exerciseFromName), draft) as Exercise[];
      return {
        title: `${mobilityPlanLabel(mobilityLevel, selected[0])} Flow ${day + 1}`,
        focus: [...new Set(personalized.map((exercise) => exercise.target.split(" · ")[0]))].join(" · "),
        duration: Math.max(1, Math.round(estimateWorkoutSeconds(personalized) / 60)),
        id: `generated-${day + 1}`,
        exercises: personalized.map((exercise) => {
          return asymmetry &&
            /hip|glute|leg|lower body/i.test(
              `${exercise.target} ${exercise.name}`,
            )
            ? {
                ...exercise,
                sets: Math.min(6, exercise.sets + 1),
                side: `${asymmetry.side} side first; complete one modest extra set only on this side`,
                why: `${exercise.why} Added because you wrote: “${asymmetry.source}”.`,
              }
            : exercise;
        }),
      };
    }),
  );
}

const isOwnerProfile = (value: Saved) =>
  value.accountEmail?.trim().toLowerCase() === "jenniferkolar410@gmail.com";
function explicitAsymmetry(
  value: Saved,
): { side: "Left" | "Right"; source: string } | null {
  // Uneven side programming is a private owner accommodation, not a public
  // FlowHF mode or recommendation feature.
  if (!isOwnerProfile(value)) return null;
  if (value.asymmetryEnabled === false) return null;
  const source = [value.goal, value.bodyReviewNotes]
    .filter(Boolean)
    .join(" ")
    .trim();
  const pattern =
    /(left|right)[^.!?]{0,60}(weaker|weakness|smaller|muscle loss|lost muscle|atrophy|asymmetr|imbalance)|(weaker|weakness|smaller|muscle loss|lost muscle|atrophy|asymmetr|imbalance)[^.!?]{0,60}(left|right)/i;
  const match = source.match(pattern);
  if (!match) return null;
  const side =
    (match[1] || match[4] || "").toLowerCase() === "left" ? "Left" : "Right";
  return {
    side,
    source: (
      source.match(new RegExp(`[^.!?]*${side}[^.!?]*`, `i`))?.[0] || source
    )
      .trim()
      .slice(0, 180),
  };
}

const workoutSelectionKey = (value: Saved) =>
  JSON.stringify({
    goal: value.goal,
    environments: value.environments,
    activity: value.activity,
    experience: value.experience,
    sessionLength: value.sessionLength,
    sex: value.sex,
    days: value.days,
    goalStyle: value.goalStyle,
    bodyAreas: value.bodyAreas || [],
    bodyReviewNotes: value.bodyReviewNotes || "",
  });

export default function FlowFitness() {
  const [screen, setScreen] = useState<Screen>("home");
  const [editingWorkoutId, setEditingWorkoutId] = useState<string | null>(null);
  const [data, setAccountData] = useState<Saved>(cleanInitial);
  const frameRef=useRef(createAccountFrameGuard());
  const testerRedeemRef=useRef(false);
  const [testerInvitePending,setTesterInvitePending]=useState(() => typeof window!=="undefined" &&
    (/^[A-Za-z0-9_-]{43}$/.test(new URLSearchParams(location.search).get('tester_invite') || '') ||
      /^[A-Za-z0-9_-]{43}$/.test(sessionStorage.getItem('flowhf:tester-invite') || '')));
  const renderFrame=frameRef.current.snapshot();
  // Every child receives an owner/epoch-bound setter. Old async callbacks cannot
  // write snapshots OR functional updates into a newly signed-in account.
  const setData:Dispatch<SetStateAction<Saved>>=useMemo(()=>action=>
    setAccountData(current=>frameRef.current.update(renderFrame,current,action)),[renderFrame.owner,renderFrame.epoch]);
  useEffect(()=>()=>{if('speechSynthesis' in window) window.speechSynthesis.cancel();},[renderFrame.owner,renderFrame.epoch]);
  const [loaded, setLoaded] = useState(false);
  const [started, setStarted] = useState(false);
  const [authUser, setAuthUser] = useState<User | null>(null);
  useEffect(() => setEditingWorkoutId(null), [authUser?.id]);
  const [bootstrapStatus, setBootstrapStatus] = useState<
    "loading" | "ready" | "error"
  >("loading");
  const [persistenceError, setPersistenceError] = useState("");
  const saveQueueRef=useRef<ReturnType<typeof createAccountSaveQueue>|null>(null);
  const [saveConflict,setSaveConflict]=useState<{base:Saved|null;local:Saved;remote:Saved|null;revision:string|null}|null>(null);
  const beginAccount=(owner:string|null|undefined)=>{
    saveQueueRef.current?.close();saveQueueRef.current=null;setSaveConflict(null);setPersistenceError('');
    const token=frameRef.current.begin(owner);
    if(owner) saveQueueRef.current=createAccountSaveQueue({owner,isCurrent:()=>frameRef.current.matches(token),
      transport:(state:Saved,expectedRevision:string,signal:AbortSignal)=>premiumFetch('/api/account/state',{method:'PUT',signal,headers:{'content-type':'application/json','x-flowhf-expected-user':owner},body:JSON.stringify({state,expectedRevision})}),
      refresh:async(signal:AbortSignal)=>{const response=await premiumFetch('/api/account/state',{signal,cache:'no-store',headers:{'x-flowhf-expected-user':owner}});if(!response.ok) throw new Error('Account refresh unavailable');return response.json();},
      onStatus:(event:{status:string;conflict?:{base:Saved|null;local:Saved;remote:Saved|null;revision:string|null}})=>{
        if(!frameRef.current.matches(token)) return;
        setPersistenceError(event.status==='saved'?'':event.status==='conflict'?'Newer account data exists. Your unsaved edits are preserved separately; nothing was overwritten.':event.status==='saving'?'Saving your changes…':'Your changes remain pending. Retry when your connection is available.');
        if(event.conflict) setSaveConflict({...event.conflict});
      }});
    return token;
  };
  useEffect(()=>()=>saveQueueRef.current?.close(),[]);
  const [entitlementReady, setEntitlementReady] = useState(false);
  const premiumReturnRef = useRef<Screen>("home");
  const restoredUserRef = useRef<string | null>(null);
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(
    null,
  );
  const [showInstallHelp, setShowInstallHelp] = useState(false);
  const installDialogRef=useRef<HTMLElement|null>(null);
  const installOpenerRef=useRef<HTMLElement|null>(null);
  useEffect(()=>{
    if(!showInstallHelp || !started || !installDialogRef.current) return;
    return containDialog(installDialogRef.current,installOpenerRef.current,()=>setShowInstallHelp(false));
  },[showInstallHelp,started,renderFrame.owner,renderFrame.epoch]);
  const [isStandalone, setIsStandalone] = useState(false);
  useEffect(() => {
    setIsStandalone(
      matchMedia("(display-mode: standalone)").matches ||
        Boolean((navigator as Navigator & { standalone?: boolean }).standalone),
    );
    const register = () => {
      if (["localhost", "127.0.0.1", "[::1]"].includes(location.hostname)) {
        // A cached Vite client cannot reconnect correctly after a server restart.
        // Offline app caching belongs to production, never local QA previews.
        void navigator.serviceWorker?.getRegistrations().then((registrations) =>
          Promise.all(registrations.map((registration) => registration.unregister())),
        );
        return;
      }
      void navigator.serviceWorker?.register("/sw.js");
    };
    if ("serviceWorker" in navigator) register();
    const ready = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as InstallPromptEvent);
    };
    addEventListener("beforeinstallprompt", ready);
    const installed = () => {
      setIsStandalone(true);
      setInstallPrompt(null);
      setShowInstallHelp(false);
    };
    addEventListener("appinstalled", installed);
    return () => {
      removeEventListener("beforeinstallprompt", ready);
      removeEventListener("appinstalled", installed);
    };
  }, []);
  const installApp = async () => {
    if(!showInstallHelp) installOpenerRef.current=document.activeElement instanceof HTMLElement?document.activeElement:null;
    if (installPrompt) {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice.outcome === "accepted") {
        setInstallPrompt(null);
        setShowInstallHelp(false);
      }
      return;
    }
    setShowInstallHelp(true);
  };
  useEffect(() => {
    const initialFrame=frameRef.current.snapshot();
    let bootstrapFrame=initialFrame;
    void (async () => {
      try {
        const session = supabase
          ? (await supabase.auth.getSession()).data.session
          : null;
        const user = session?.user || null;
        if(!frameRef.current.matches(initialFrame)) return;
        bootstrapFrame=beginAccount(user?.id);
        setAuthUser(user);
        let saved: Saved | null = null;
        if (user) {
          const response = await premiumFetch("/api/account/state", {
            cache: "no-store",
            headers:{"x-flowhf-expected-user":user.id},
          });
          if(!frameRef.current.matches(bootstrapFrame)) return;
          if (response.status === 401 && supabase) {
            await supabase.auth.signOut({ scope: "local" });
            setAuthUser(null);
            beginAccount(null);
            setAccountData(cleanInitial);
            setStarted(false);
            history.replaceState(
              { flowScreen: "welcome" },
              "",
              location.pathname,
            );
            setLoaded(true);
            restoredUserRef.current = null;
            setBootstrapStatus("ready");
            return;
          }
          if (!response.ok) throw new Error("Account state unavailable");
          const result = accountEnvelope(await response.json(),user.id);
          if(!frameRef.current.matches(bootstrapFrame)) return;
          saveQueueRef.current?.hydrate(result,result.state?persistedAccountState(normalizeSavedState(result.state),{userId:user.id,email:user.email}):undefined);
          saved = result.state ? normalizeSavedState(result.state) : null;
          if(saved?.profileId && saved.profileId!==user.id) throw new Error('Account identity mismatch');
        }
        let hasSavedProfile = false;
        if (saved) {
          // A verified non-null server snapshot remains authoritative even if
          // it only contains unknown future fields or unfinished answers.
          const hasCreatedData = true;
          if (hasCreatedData) {
            hasSavedProfile = true;
            const restored =
              user
                ? {
                    ...saved,
                    profileId:user.id,
                    accountCreated: true,
                    accountEmail: user.email,
                    name:
                      saved.name ||
                      String(user.user_metadata?.display_name || ""),
                  }
                : saved;
            if(!frameRef.current.hydrate(bootstrapFrame,restored)) return;
            setAccountData(restored);
            setStarted(!!(completedOnboarding(saved) || saved.accountCreated));
          }
        }
        if(user && !hasSavedProfile) {
          const emptyOwned={...cleanInitial,profileId:user.id,accountCreated:true,accountEmail:user.email,name:String(user.user_metadata?.display_name || '')};
          if(!frameRef.current.hydrate(bootstrapFrame,emptyOwned)) return;
          setAccountData(emptyOwned);
          setStarted(true);
          setScreen('builder');
          hasSavedProfile=true;
        }
        const route = history.state?.flowScreen as
          Screen | "welcome" | undefined;
        if (hasSavedProfile && route && route !== "welcome") {
          setScreen(route);
          setStarted(true);
        } else
          history.replaceState(
            { flowScreen: hasSavedProfile ? "home" : "welcome" },
            "",
          );
        setLoaded(true);
        restoredUserRef.current = user?.id || null;
        setBootstrapStatus("ready");
      } catch {
        if(!frameRef.current.matches(bootstrapFrame)) return;
        setLoaded(true);
        setBootstrapStatus("error");
      }
    })();
  }, []);
  useEffect(() => {
    const key='flowhf:tester-invite',params=new URLSearchParams(location.search),incoming=params.get('tester_invite');
    if(incoming&&/^[A-Za-z0-9_-]{43}$/.test(incoming)){sessionStorage.setItem(key,incoming);setTesterInvitePending(true);params.delete('tester_invite');history.replaceState(history.state,'',`${location.pathname}${params.size?`?${params}`:''}${location.hash}`);}
    const token=sessionStorage.getItem(key);if(!authUser||!token||testerRedeemRef.current)return;
    testerRedeemRef.current=true;
    void premiumFetch('/api/tester/redeem',{method:'POST',headers:{'content-type':'application/json','x-flowhf-expected-user':authUser.id},body:JSON.stringify({token})}).then(async response=>{const result=await response.json() as {ok?:boolean};if(response.ok&&result.ok){sessionStorage.removeItem(key);setTesterInvitePending(false);location.reload();return;}testerRedeemRef.current=false;}).catch(()=>{testerRedeemRef.current=false;});
  },[authUser]);
  useEffect(() => {
    if (!supabase) return;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      const user = session?.user;
      if (!user) {
        beginAccount(null);
        restoredUserRef.current = null;
        setAuthUser(null);
        setAccountData(cleanInitial);
        setStarted(false);
        setScreen("home");
        setBootstrapStatus("ready");
        setLoaded(true);
        history.replaceState({ flowScreen: "welcome" }, "", location.pathname);
        return;
      }
      if (restoredUserRef.current === user.id) return;
      restoredUserRef.current = user.id;
      const pendingFrame=beginAccount(user.id);
      setAuthUser(user);
      setBootstrapStatus("loading");
      setAccountData(cleanInitial);
      setTimeout(() => {if(frameRef.current.matches(pendingFrame)) void authenticated(user, false);}, 0);
    });
    return () => subscription.unsubscribe();
  }, []);
  useEffect(() => {
    if (!loaded || bootstrapStatus!=="ready" || !authUser || !frameRef.current.owns(renderFrame,data)) return;
    const receiptFrame=renderFrame;
    const params = new URLSearchParams(location.search),
      checkoutId = params.get("session_id");
    if (params.get("checkout") !== "success" || !checkoutId) return;
    void (async () => {
      try {
        if(!frameRef.current.matches(receiptFrame)) return;
        const headers = {'x-flowhf-expected-user':receiptFrame.owner!},
          response = await premiumFetch(
            `/api/billing/receipt?session_id=${encodeURIComponent(checkoutId)}`,
            { cache: "no-store", headers },
          );
        const receipt = (await response.json()) as BillingReceipt & {
          error?: string;
        };
        if(!frameRef.current.matches(receiptFrame)) return;
        if (response.ok && receipt.paid) {
          const accessResponse = await premiumFetch("/api/billing/entitlement", {
              cache: "no-store",
              headers,
            }),
            access = entitlementProjection(await accessResponse.json(),accessResponse.ok);
          if(!frameRef.current.matches(receiptFrame)) return;
          setData((current) => ({
            ...current,
            subscriptionStatus:
              accessResponse.ok && access.active ? "active" : "pending",
            subscriptionTier:
              accessResponse.ok && access.active ? "flowhf-monthly" : undefined,
            subscriptionAccess:access.access,
            subscriptionCheckedAt: new Date().toISOString(),
            subscriptionCurrentPeriodEnd: access.currentPeriodEnd,
            subscriptionCancelAtPeriodEnd: access.cancelAtPeriodEnd,
            subscriptionCancelAt: access.cancelAt,
            lastReceipt: receipt,
          }));
          if (accessResponse.ok && access.active) {
            setStarted(true);
            setScreen("home");
            history.replaceState({ flowScreen: "home" }, "", location.pathname);
          }
        }
      } catch {}
    })();
  }, [loaded,authUser?.id,bootstrapStatus]);
  useEffect(() => {
    if (!loaded || bootstrapStatus!=="ready" || !authUser || !frameRef.current.owns(renderFrame,data)) return;
    const accessFrame=renderFrame;
    let canceled = false;
    setEntitlementReady(false);
    void (async () => {
      try {
        const response = await premiumFetch("/api/billing/entitlement", {
          cache: "no-store",
          headers: {'x-flowhf-expected-user':accessFrame.owner!},
        });
        const result = entitlementProjection(await response.json(),response.ok);
        if (!canceled && frameRef.current.matches(accessFrame))
          setData((current) => ({
            ...current,
            subscriptionStatus: result.active ? "active" : "none",
            subscriptionTier: result.active ? "flowhf-monthly" : undefined,
            subscriptionAccess: result.access || "free",
            subscriptionCheckedAt: new Date().toISOString(),
            subscriptionCurrentPeriodEnd: result.currentPeriodEnd,
            subscriptionCancelAtPeriodEnd: result.cancelAtPeriodEnd,
            subscriptionCancelAt: result.cancelAt,
          }));
      } catch {
        if (!canceled && frameRef.current.matches(accessFrame))
          setData((current) => ({
            ...current,
            subscriptionStatus: "none",
            subscriptionTier: undefined,
            subscriptionAccess: "free",
            subscriptionCheckedAt: new Date().toISOString(),
            subscriptionCurrentPeriodEnd: null,
            subscriptionCancelAtPeriodEnd: false,
            subscriptionCancelAt: null,
          }));
      } finally {
        if (!canceled && frameRef.current.matches(accessFrame)) setEntitlementReady(true);
      }
    })();
    return () => {
      canceled = true;
    };
  }, [loaded, authUser?.id,bootstrapStatus]);
  useEffect(() => {
    const back = (e: PopStateEvent) => {
      const route = e.state?.flowScreen as Screen | "welcome" | undefined;
      if (!route || route === "welcome") {
        setStarted(false);
        setScreen("home");
      } else {
        setStarted(true);
        setScreen(route);
      }
      window.scrollTo(0, 0);
    };
    addEventListener("popstate", back);
    return () => removeEventListener("popstate", back);
  }, []);
  useEffect(() => {
    const hasCreatedData = !!(
      data.accountCreated ||
      data.onboarded ||
      data.name ||
      data.goal.trim() ||
      data.mealPrefs ||
      data.checkins.length ||
      data.completed
    );
    if (!loaded || !started || !hasCreatedData) return;
    if (authUser && supabase) {
      const saveFrame=frameRef.current.snapshot();
      const owned=ownedAccountWrite(frameRef.current,saveFrame,data,authUser);
      if(!owned) return;
      const timer = setTimeout(
        () => {
          if(!frameRef.current.owns(saveFrame,data)) return;
          saveQueueRef.current?.enqueue(persistedAccountState(owned,{userId:authUser.id,email:authUser.email}));
        },
        250,
      );
      return () => clearTimeout(timer);
    }
    return;
  }, [data, loaded, started, authUser]);
  useEffect(() => {
    const lockedScreens: Screen[] = ["plan", "custom-workout", "meals"];
    if (
      loaded &&
      entitlementReady &&
      data.resultsGenerated &&
      !hasActiveSubscription(data) &&
      lockedScreens.includes(screen)
    ) {
      premiumReturnRef.current = screen;
      history.replaceState({ flowScreen: "subscribe" }, "");
      setScreen("subscribe");
    }
  }, [
    data.resultsGenerated,
    data.subscriptionStatus,
    data.subscriptionCheckedAt,
    entitlementReady,
    loaded,
    screen,
  ]);
  useEffect(() => {
    if (
      loaded &&
      entitlementReady &&
      screen === "subscribe" &&
      hasActiveSubscription(data)
    ) {
      const destination = premiumReturnRef.current;
      premiumReturnRef.current = "home";
      history.replaceState({ flowScreen: destination }, "");
      setScreen(destination);
      window.scrollTo(0, 0);
    }
  }, [
    data.subscriptionStatus,
    data.subscriptionCheckedAt,
    entitlementReady,
    loaded,
    screen,
  ]);
  const go = (s: Screen) => {
    if(!frameRef.current.matches(renderFrame)) return;
    setEditingWorkoutId(null);
    if (
      ["plan", "custom-workout", "meals"].includes(s) &&
      data.resultsGenerated &&
      (!entitlementReady || !hasActiveSubscription(data))
    ) {
      premiumReturnRef.current = s;
      s = "subscribe";
    }
    history.pushState({ flowScreen: s }, "");
    setScreen(s);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const selectedBaseWorkout=selectedWorkoutRecord(data.plan,data.activeWorkoutId) as Workout | null;
  const todayOverlay=selectedDayWorkout(data,localDateKey(),selectedBaseWorkout);
  const selectedWorkout=todayOverlay.workout as Workout | null;
  const clearData = async () => {
    if(!frameRef.current.matches(renderFrame))return;
    beginAccount(null);setAccountData(cleanInitial);setStarted(false);
    try { await clearFlowDeviceData(localStorage,'caches' in window ? window.caches : null,authUser?.id,sessionStorage); }
    catch { alert('Device clearing did not finish. Server information was not changed. Please retry.'); return; }
    if (authUser) {
      // Server-synced account data is intentionally untouched. Reload it on the
      // next page load so this action cannot masquerade as account deletion.
      location.reload();
      return;
    }
    setAccountData(cleanInitial);
    setStarted(false);
    history.pushState({ flowScreen: "welcome" }, "");
    setScreen("home");
  };
  const authenticated = async (user: User, isNew: boolean) => {
    const invocationFrame=frameRef.current.snapshot();
    const actualSession=supabase ? (await supabase.auth.getSession()).data.session : null;
    if(!frameRef.current.matches(invocationFrame) || actualSession?.user.id!==user.id) return;
    const hydrationFrame=beginAccount(user.id);
    const currentHydration=()=>frameRef.current.matches(hydrationFrame);
    setAuthUser(user);
    setBootstrapStatus("loading");
    setEntitlementReady(false);
    setPersistenceError("");
    try {
    const testerKey='flowhf:tester-invite',testerToken=sessionStorage.getItem(testerKey);
    if(testerToken && !testerRedeemRef.current) {
      testerRedeemRef.current=true;
      const redeemResponse=await premiumFetch('/api/tester/redeem',{method:'POST',headers:{'content-type':'application/json','x-flowhf-expected-user':user.id},body:JSON.stringify({token:testerToken})});
      const redeemResult=await redeemResponse.json() as {ok?:boolean;error?:string};
      if(!redeemResponse.ok||!redeemResult.ok) {testerRedeemRef.current=false;throw new Error(redeemResult.error || 'Tester access could not be activated.');}
      sessionStorage.removeItem(testerKey);setTesterInvitePending(false);
    }
    let next: Saved | null = null;
    {
      const response = await premiumFetch("/api/account/state", {
        cache: "no-store",
        headers:{"x-flowhf-expected-user":user.id},
      });
      if(!currentHydration()) return;
      if (!response.ok) {
        if (response.status === 401 && supabase) {
          await supabase.auth.signOut({ scope: "local" });
          setAuthUser(null);
          beginAccount(null);
          setAccountData(cleanInitial);
          setStarted(false);
          setScreen("home");
          setLoaded(true);
          history.replaceState(
            { flowScreen: "welcome" },
            "",
            location.pathname,
          );
          setBootstrapStatus("ready");
          return;
        }
        setBootstrapStatus("error");
        return;
      }
      const result = accountEnvelope(await response.json(),user.id);
      if(!currentHydration()) return;
      saveQueueRef.current?.hydrate(result,result.state?persistedAccountState(normalizeSavedState(result.state),{userId:user.id,email:user.email}):undefined);
      next = result.state ? normalizeSavedState(result.state) : null;
      if(next?.profileId && next.profileId!==user.id) throw new Error('Account identity mismatch');
    }
    next = next || {
      ...cleanInitial,
      name:
        String(user.user_metadata?.display_name || ""),
      accountEmail: user.email,
      accountCreated: true,
      profileId: user.id,
      sessionId: newPrivateId("session"),
    };
    if (supabase) {
      const token = (await supabase.auth.getSession()).data.session
        ?.access_token;
      if(!currentHydration()) return;
      if (token) {
        const access = (await premiumFetch("/api/billing/entitlement", {
          cache: "no-store",
          headers: {'x-flowhf-expected-user':user.id},
        })
          .then(async(response) => entitlementProjection(await response.json(),response.ok))
          .catch(() => null));
        if(!currentHydration()) return;
        next = access?.active
          ? {
              ...next,
              subscriptionStatus: "active",
              subscriptionTier: "flowhf-monthly",
              subscriptionAccess:access.access,
              subscriptionCheckedAt: new Date().toISOString(),
              subscriptionCurrentPeriodEnd: access.currentPeriodEnd,
              subscriptionCancelAtPeriodEnd: access.cancelAtPeriodEnd,
              subscriptionCancelAt: access.cancelAt,
            }
          : {
              ...next,
              subscriptionStatus: "none",
              subscriptionTier: undefined,
              subscriptionAccess: "free",
              subscriptionCheckedAt: new Date().toISOString(),
              subscriptionCurrentPeriodEnd: null,
              subscriptionCancelAtPeriodEnd: false,
              subscriptionCancelAt: null,
            };
      }
      const owned = {
        ...normalizeSavedState(next),
        accountCreated: true,
        accountEmail: user.email,
        profileId: user.id,
      };
      if(!currentHydration()) return;
      next=owned;
    }
    if(!currentHydration() || !frameRef.current.hydrate(hydrationFrame,next)) return;
    setAccountData(next);
    setLoaded(true);
    setBootstrapStatus("ready");
    setStarted(true);
    const intended = new URLSearchParams(location.search).get("intent");
    const destination: Screen =
      intended === "today"
        ? "workout"
        : intended === "onboarding" && !completedOnboarding(next)
          ? "builder"
          : completedOnboarding(next)
            ? "home"
            : "builder";
    history.pushState({ flowScreen: destination }, "", location.pathname);
    setScreen(destination);
    } catch {
      if(currentHydration()) {
        setLoaded(true);
        setBootstrapStatus("error");
      }
    }
  };
  if (accountBootstrapView(bootstrapStatus) === "loading" || !loaded)
    return (
      <main className="bootstrap-state" role="status">
        Loading your FlowHF account…
      </main>
    );
  if (accountBootstrapView(bootstrapStatus) === "recoverable-error")
    return (
      <main className="bootstrap-state" role="alert">
        <h1>We couldn’t load your FlowHF account.</h1>
        <p>Your saved information has not been changed.</p>
        <button className="primary" onClick={() => location.reload()}>
          Retry
        </button>
      </main>
    );
  if (started && authUser && (data.profileId!==authUser.id || !frameRef.current.owns(renderFrame,data)))
    return <main className="bootstrap-state" role="status">Loading your FlowHF account…</main>;
  if (!started) return <Welcome onAuthenticated={authenticated} testerMode={testerInvitePending} />;
  return (
    <div className="app-shell" key={`${renderFrame.owner}:${renderFrame.epoch}`}>
      {persistenceError && (
        <div className="sync-error" role="alert">
          <span>{persistenceError}</span>
          <button
            className="secondary"
            disabled={!!saveConflict}
            onClick={() => saveQueueRef.current?.retry()}
          >
            Retry sync
          </button>
        </div>
      )}
      {saveConflict && <section className="sync-error" aria-label="Account save conflict">
        <div style={{minWidth:0,maxWidth:'100%'}}><h2>Review unsaved changes</h2><p>Your local edits and the latest server state are retained in this open session. Plans, histories and unknown fields are never merged automatically. For a complex conflict, save a private copy before refreshing or signing out; automatic reconciliation is unavailable.</p>
          <button className="secondary" disabled={!saveConflict.remote} onClick={()=>{
            const remote=saveQueueRef.current?.useRemote();
            if(remote) {setSaveConflict(null);setData(normalizeSavedState(remote));}
          }}>Discard local edits and use server state</button>
          <button className="secondary" disabled={!safeAccountReplay(saveConflict.base,saveConflict.local,saveConflict.remote)} onClick={()=>{
            const replay=saveQueueRef.current?.resolveSafe();if(replay) {setSaveConflict(null);setData(normalizeSavedState(replay));}
          }}>Reapply non-conflicting preference edits</button>
          <button className="secondary" onClick={()=>{
            if(!frameRef.current.matches(renderFrame) || saveConflict.local.profileId!==authUser?.id) return;
            const url=URL.createObjectURL(new Blob([JSON.stringify(saveConflict,null,2)],{type:'application/json'}));
            const link=document.createElement('a');link.href=url;link.download='FlowHF-unsaved-changes.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),0);
          }}>Save private conflict copy to device</button>
          <p>This copy includes your private account information. Keep it somewhere safe; it is not uploaded or automatically imported.</p>
          <details><summary>Preserved local edits</summary><pre style={{maxHeight:240,overflow:'auto',whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{JSON.stringify(saveConflict.local,null,2)}</pre></details>
          <details><summary>Latest server state</summary><pre style={{maxHeight:240,overflow:'auto',whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{saveConflict.remote?JSON.stringify(saveConflict.remote,null,2):'Server refresh unavailable. Retry above; your edits are retained.'}</pre></details>
        </div>
      </section>}
      <aside className="sidebar">
        <button className="brand" onClick={() => go("home")}>
          <span className="brandmark" role="img" aria-label="Flow Health & Fitness logo">
            <img src="/flowhf-logo-v4.jpg" alt="" aria-hidden="true" />
          </span>
          <span className="brandname">Flow Health &amp; Fitness</span>
        </button>
        <div className="nav-label">MENU</div>
        <nav>
          {(completedOnboarding(data)
            ? nav
            : nav.filter((n) => n.id === "builder" || n.id === "profile")
          ).map((n) => (
            <button
              key={n.id}
              className={screen === n.id ? "active" : ""}
              aria-current={screen === n.id ? "page" : undefined}
              onClick={() => go(n.id as Screen)}
              aria-label={`${n.label}${["plan", "custom-workout", "meals"].includes(n.id) && !hasActiveSubscription(data) ? " — Flow+" : ""}`}
            >
              <span>{n.icon}</span>
              {n.label}
              {["plan", "custom-workout", "meals"].includes(n.id) &&
                !hasActiveSubscription(data) && (
                  <small className="nav-tier">FLOW+</small>
                )}
            </button>
          ))}
        </nav>
        <div className="side-quote">
          <span>✦</span>
          <b>Move with your body.</b>
          <p>Your plan adapts as you grow.</p>
        </div>
        {!isStandalone && (
          <button className="install-app-button" onClick={installApp}>
            <span>＋</span>
            <b>Install FlowHF app</b>
          </button>
        )}
        <button className="profile-mini" onClick={() => go("profile")}>
          <span className="avatar">
            {data.name?.slice(0, 2).toUpperCase() || "G"}
          </span>
          <span>
            <b>
              {data.name ||
                (authUser?.email
                  ? authUser.email.split("@")[0]
                  : "Your profile")}
            </b>
            <small>View profile</small>
          </span>
          <span>›</span>
        </button>
      </aside>
      <main>
        {screen === "home" &&
          (data.plan.length ? (
            <Home data={data} setData={setData} go={go} startWorkout={(id) => { setData((current) => ({ ...current, activeWorkoutId: id })); go("workout"); }} />
          ) : (
            <Builder data={data} setData={setData} go={go} />
          ))}{" "}
        {screen === "builder" && (
          <Builder data={data} setData={setData} go={go} />
        )}{" "}
        {screen === "subscribe" && (
          <SubscriptionGate
            data={data}
            setData={setData}
            go={go}
            authUser={authUser}
            onAuthenticated={authenticated}
            onUnlocked={() => go("plan")}
            isCurrent={() => billingCallbackIsCurrent(frameRef.current,renderFrame,authUser?.id)}
          />
        )}{" "}
        {screen === "plan" &&
          (data.plan.length ? (
            <Plan data={data} setData={setData} go={go} editWorkout={(id) => { go("custom-workout"); setEditingWorkoutId(id); }} />
          ) : (
            <Builder data={data} setData={setData} go={go} />
          ))}{" "}
        {screen === "custom-workout" && (
          <CustomWorkoutBuilder key={editingWorkoutId || "new"} editingWorkoutId={editingWorkoutId} data={data} setData={setData} go={go} />
        )}{" "}
        {screen === "meals" && <Meals data={data} setData={setData} />}{" "}
        {screen === "workout" && data.plan.length > 0 && !selectedWorkout && (
          <section className="page" role="status"><h1>No workout to start right now</h1><p>{todayOverlay.notice || 'Choose a saved workout. Your history has not changed.'}</p><button onClick={() => go("home")}>Return to Today</button></section>
        )}
        {screen === "workout" && selectedWorkout && (
          <Live
            workout={selectedWorkout}
            partial={data.partialWorkout}
            savePartial={(partial) =>
              setData((current) => ({ ...current, partialWorkout: {...partial,workoutSnapshot:selectedWorkout} }))
            }
            discardPartial={() => {
              setData((current) => ({ ...current, partialWorkout: undefined }));
              go(hasActiveSubscription(data) ? "plan" : "home");
            }}
            finish={(session) => {
              setData((current) => {
                if (
                  (current.workoutSessions || []).some(
                    (item) => item.id === session.id,
                  )
                )
                  return current;
                const previousSessions = current.workoutSessions || [];
                const sessions = appendCompletedSession(previousSessions, session);
                if (sessions === previousSessions) return current;
                const sequence=sessions.length;
                queueMicrotask(()=>{
                  void trackProductEvent("workout_completed",{sequence});
                  if(sequence===2) void trackProductEvent("second_workout_completed",{sequence});
                });
                return {
                  ...current,
                  partialWorkout: undefined,
                  workoutSessions: sessions,
                  completed: sessions.length,
                  minutes: Math.round(
                    sessions.reduce(
                      (sum, item) => sum + item.activeSeconds,
                      0,
                    ) / 60,
                  ),
                };
              });
              go("home");
            }}
            exit={() => go(hasActiveSubscription(data) ? "plan" : "home")}
          />
        )}{" "}
        {screen === "run" && (
          <RunTracker
            saveRun={(run) => setData((current) => ({...current,runs:upsertOutdoorRecord(current.runs || [],run)}))}
            finishRun={(run) => {setData((current) => ({...current,runs:upsertOutdoorRecord(current.runs || [],run)}));go("home");}}
            close={() => go("home")}
            resumeRun={[...(data.runs || [])].reverse().find((run)=>run.status==="unfinished")}
          />
        )}{" "}
        {screen === "progress" && <Progress data={data} setData={setData} />}{" "}
        {screen === "profile" && (
          <Profile
            data={data}
            setData={setData}
            clearData={clearData}
            authUser={authUser}
            onAuthenticated={authenticated}
            onSignOut={async () => {
              if(!frameRef.current.matches(renderFrame)) return;
              if (supabase) await supabase.auth.signOut();
              if(frameRef.current.snapshot().owner && !frameRef.current.matches(renderFrame)) return;
              beginAccount(null);
              setAuthUser(null);
              setAccountData(cleanInitial);
              setEntitlementReady(false);
              setStarted(false);
              history.pushState({ flowScreen: "welcome" }, "");
              setScreen("home");
            }}
          />
        )}
      </main>
      {screen !== "workout" && (
        <nav className="mobile-nav">
          {(completedOnboarding(data)
            ? nav
            : nav.filter((n) => n.id === "builder" || n.id === "profile")
          )
            .filter((n) =>
              ["home", "builder", "workout", "progress", "profile"].includes(
                n.id,
              ),
            )
            .map((n) => (
              <button
                key={n.id}
                className={`${screen === n.id ? "active" : ""} ${n.id === "workout" ? "start-nav" : ""}`}
                aria-current={screen === n.id ? "page" : undefined}
                aria-label={n.mobile || n.label}
                onClick={() => go(n.id as Screen)}
              >
                <span>{n.icon}</span>
                {n.mobile || n.label}
              </button>
            ))}
        </nav>
      )}
      {!isStandalone && (
        <button
          className="mobile-install"
          onClick={installApp}
          aria-label="Install FlowHF app"
        >
          ＋
        </button>
      )}
      {showInstallHelp && (
        <div
          className="account-modal-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setShowInstallHelp(false);
          }}
        >
          <section
            className="account-modal install-help"
            ref={installDialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby="install-title"
          >
            <button
              className="account-modal-close"
              aria-label="Close install instructions"
              onClick={() => setShowInstallHelp(false)}
            >
              ×
            </button>
            <span className="eyebrow">TAKE YOUR FLOW WITH YOU</span>
            <h2 id="install-title">Install the FlowHF web app</h2>
            <p className="install-unlocked">
              Your plan is unlocked. Add FlowHF to your phone now for a
              full-screen workout and meal-planning experience.
            </p>
            {installPrompt && (
              <button
                className="primary install-now-button"
                onClick={installApp}
              >
                ＋ Install FlowHF now
              </button>
            )}
            <div className="install-platform">
              <b>On iPhone or iPad</b>
              <p>
                Open FlowHF in Safari, tap the Share button <span>□↑</span>,
                choose <b>Add to Home Screen</b>, then tap Add.
              </p>
            </div>
            <div className="install-platform">
              <b>On Android</b>
              <p>
                {installPrompt
                  ? "Tap Install FlowHF now above and confirm."
                  : "Open the browser menu ⋮, choose Install app or Add to Home screen, then confirm."}
              </p>
            </div>
            <p className="install-note">
              Already installed? Close this message and continue to your plan.
              FlowHF automatically fits your phone or tablet.
            </p>
            <button
              className="secondary install-later-button"
              onClick={() => setShowInstallHelp(false)}
            >
              Not now—view my plan
            </button>
          </section>
        </div>
      )}
    </div>
  );
}

function Welcome({
  onAuthenticated,
  testerMode,
}: {
  onAuthenticated: (user: User, isNew: boolean) => void | Promise<void>;
  testerMode: boolean;
}) {
  const directIntent =
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).has("intent");
  const [showAccount, setShowAccount] = useState(directIntent || testerMode);
  const [authMode, setAuthMode] = useState<"signup" | "signin">(
    directIntent ? "signin" : "signup",
  );
  const accountOpenerRef = useRef<HTMLButtonElement | null>(null);
  const accountDialogRef = useRef<HTMLElement | null>(null);
  const pricingRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    void trackProductEvent("landing_viewed", { screen: "welcome" });
    const section=testerMode ? null : pricingRef.current;
    if(!section) return;
    let recorded=false;
    const observer=new IntersectionObserver(entries=>{
      if(!recorded&&entries.some(entry=>entry.isIntersecting)) {
        recorded=true;void trackProductEvent("pricing_viewed",{screen:"welcome"});observer.disconnect();
      }
    },{threshold:.35});
    observer.observe(section);return()=>observer.disconnect();
  }, []);
  const closeAccount = () => {
    setShowAccount(false);
    requestAnimationFrame(() => accountOpenerRef.current?.focus());
  };
  useEffect(() => {
    if (!showAccount) return;
    const dialog = accountDialogRef.current;
    if (!dialog) return;
    const focusable = () => Array.from(dialog.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex="0"]',
    )).filter((element) => element.getClientRects().length > 0);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const keepFocusInside = (event: FocusEvent) => {
      if (!dialog.contains(event.target as Node))
        (focusable()[0] || dialog).focus();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeAccount();
      } else if (event.key === "Tab") {
        const controls = focusable();
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (!first) {
          event.preventDefault();
          dialog.focus();
        } else if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("focusin", keepFocusInside);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("focusin", keepFocusInside);
    };
  }, [showAccount]);
  return (
    <main className="welcome-screen">
      <nav>
        <div className="brand">
          <span className="brandmark" role="img" aria-label="Flow Health & Fitness logo">
            <img src="/flowhf-logo-v4.jpg" alt="" aria-hidden="true" />
          </span>
          <span className="brandname">Flow Health &amp; Fitness</span>
        </div>
        <span>Wellness that adapts to you.</span>
      </nav>
      <section className="welcome-hero">
        <div className="welcome-art">
          <div className="flow-ring">
            <i>✦</i>
            <b>MOVE</b>
            <span>NOURISH</span>
            <small>GROW</small>
            <em>FLOW</em>
          </div>
        </div>
        <div className="welcome-copy">
          <span className="eyebrow">{testerMode ? 'INVITED TESTER ACCESS' : 'MOVE · NOURISH · GROW · FLOW'}</span>
          <h1>{testerMode ? 'Your payment-free FlowHF test is ready.' : <>Fitness that adapts when life doesn&apos;t follow the plan.</>}</h1>
          <p>
            {testerMode ? 'Create a tester account to activate seven days of full access. No payment information is requested, and access automatically changes to Free Flow afterward.' : <>Get personalized home or gym workouts, flexible weekly planning,
            and judgment-free progress tracking—even when your schedule,
            energy, or equipment changes.</>}
          </p>
          <button
            className="primary"
            onClick={(event) => {
              accountOpenerRef.current = event.currentTarget;
              setAuthMode("signup");
              setShowAccount(true);
              void trackProductEvent("signup_started", { method: "hero" });
            }}
          >
            {testerMode ? 'Activate tester access' : 'Build my personalized Flow'} <span>→</span>
          </button>
          <div className="welcome-auth-actions">
            <button
              className="secondary welcome-account"
              onClick={(event) => {
                accountOpenerRef.current = event.currentTarget;
                setAuthMode("signin");
                setShowAccount(true);
              }}
            >
              Sign in
            </button>
          </div>
          <small>
            Start with a focused questionnaire. Your answers and progress stay
            connected securely to your account across devices.
          </small>
        </div>
      </section>
      <section className="welcome-value" aria-labelledby="welcome-value-title">
        <div className="welcome-section-heading">
          <span className="eyebrow">BUILT FOR REAL LIFE</span>
          <h2 id="welcome-value-title">A plan you can keep using when the week changes</h2>
          <p>FlowHF is designed for beginners and returning exercisers who want clear guidance without rigid, all-or-nothing rules.</p>
        </div>
        <div className="welcome-benefits">
          <article><span aria-hidden="true">01</span><h3>Tell Flow what you want</h3><p>Use everyday language. Flow turns your goals, ability, schedule, and available equipment into a structured plan.</p></article>
          <article><span aria-hidden="true">02</span><h3>Adjust the day—not the goal</h3><p>Short on time, low on energy, or missing equipment? Adjust My Day helps reshape the session around today.</p></article>
          <article><span aria-hidden="true">03</span><h3>See honest progress</h3><p>Track completed movement, active minutes, check-ins, and consistency from real saved activity—not made-up trends.</p></article>
        </div>
      </section>
      <section ref={pricingRef} className="welcome-membership" aria-labelledby="welcome-membership-title">
        <div>
          <span className="eyebrow">{testerMode ? 'OWNER TESTER PROGRAM' : 'FLOW+'}</span>
          <h2 id="welcome-membership-title">{testerMode ? 'Seven days of the complete experience' : 'Your personalized plan, meals, and progress in one place'}</h2>
          <p>{testerMode ? 'This invitation bypasses checkout. Sign up or sign in, and the full experience activates automatically.' : 'Complete onboarding first and preview your Flow before choosing to unlock the full experience.'}</p>
          <ul>
            <li>Personalized workouts with live guidance and substitutions</li>
            <li>Meal planning, complete recipes, pantry, and grocery tools</li>
            <li>Schedule-aware adaptations and progress check-ins</li>
            <li>{testerMode ? 'No card, checkout, or payment information' : 'Secure account sync and Stripe billing management'}</li>
          </ul>
        </div>
        <div className="welcome-price-card">
          <span>{testerMode ? 'TESTER INVITATION' : 'FLOW+ MONTHLY'}</span>
          <p><b>{testerMode ? '$0' : '$11.11'}</b><small>{testerMode ? ' / tester week' : '/ month'}</small></p>
          <strong>{testerMode ? 'Full access for seven days' : 'Start with a 7-day trial'}</strong>
          <small>{testerMode ? 'No payment method. After seven days, your account automatically continues in Free Flow.' : 'You review your generated preview first, then confirm the trial securely with Stripe. $11.11/month begins after 7 days unless you cancel before the trial ends.'}</small>
          <button className="primary" onClick={(event) => { accountOpenerRef.current = event.currentTarget; setAuthMode("signup"); setShowAccount(true); void trackProductEvent("signup_started", { method: "pricing" }); }}>
            {testerMode ? 'Create tester account' : 'Create my account'} <span>→</span>
          </button>
        </div>
      </section>
      <footer>Fitness that adapts when life doesn&apos;t follow the plan · Flow Health &amp; Fitness</footer>
      {showAccount && (
        <div
          className="account-modal-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) closeAccount();
          }}
        >
          <section
            className="account-modal"
            ref={accountDialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-account-title"
          >
            <button
              className="account-modal-close"
              aria-label="Close account form"
              onClick={closeAccount}
            >
              ×
            </button>
            <AuthPanel
              key={authMode}
              initialMode={authMode}
              onAuthenticated={onAuthenticated}
            />
          </section>
        </div>
      )}
    </main>
  );
}

function AuthPanel({
  onAuthenticated,
  initialMode = "signup",
}: {
  onAuthenticated: (user: User, isNew: boolean) => void | Promise<void>;
  initialMode?: "signup" | "signin";
}) {
  const [mode, setMode] = useState<"signup" | "signin">(initialMode);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [confirmationEmail, setConfirmationEmail] = useState("");
  const [showPassword,setShowPassword]=useState(false);
  const [showConfirm,setShowConfirm]=useState(false);
  const sendPasswordReset = async () => {
    setMessage("");
    if (!supabase)
      return setMessage("Account service is temporarily unavailable.");
    if (!email.trim()) return setMessage("Enter your email address first.");
    if (!/^\S+@\S+\.\S+$/.test(email.trim()))
      return setMessage("Enter a valid email address to reset your password.");
    setBusy(true);
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: "https://flowhf.com/?recovery=password",
    });
    setMessage(
      error
        ? error.message
        : "Password reset instructions have been sent if that account exists.",
    );
    setBusy(false);
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setMessage("");
    if (!supabase)
      return setMessage("Account service is temporarily unavailable.");
    if (!/^\S+@\S+\.\S+$/.test(email))
      return setMessage("Enter a valid email address.");
    if (password.length < 8)
      return setMessage("Use at least 8 characters for your password.");
    if (mode === "signup" && !name.trim())
      return setMessage("Enter your name.");
    if (mode === "signup" && password !== confirm)
      return setMessage("Passwords do not match.");
    if (mode === "signup" && !accepted)
      return setMessage("Accept the Terms and Privacy Notice to continue.");
    setBusy(true);
    if (mode === "signup") {
      const guest = readSavedState("flowhf:guest") ||
        readSavedState("flow-fitness") || {
          ...cleanInitial,
          name: name.trim(),
        };
      localStorage.setItem(
        pendingSignupKey,
        JSON.stringify({
          ...guest,
          name: guest.name || name.trim(),
          pendingEmail: email.trim().toLowerCase(),
        }),
      );
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          emailRedirectTo: "https://flowhf.com",
          data: { display_name: name.trim() },
        },
      });
      if (error) setMessage(error.message);
      else if (data.session && data.user) {
        await trackProductEvent("signup_completed", { method: "email" });
        await onAuthenticated(data.user, true);
      }
      else {
        setConfirmationEmail(email.trim().toLowerCase());
        setMessage("");
      }
    } else {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) setMessage(error.message);
      else if (data.user) {
        let completedSignup=false;
        try {
          const pending=JSON.parse(localStorage.getItem(pendingSignupKey)||'null');
          completedSignup=pending?.pendingEmail===email.trim().toLowerCase();
        } catch { /* A malformed device draft cannot grant account state. */ }
        if(completedSignup) await trackProductEvent("signup_completed", { method: "email_confirmation" });
        await onAuthenticated(data.user, false);
      }
    }
    setBusy(false);
  };
  return (
    <>
      <span className="eyebrow">YOUR FLOW, SAVED</span>
      <h2 id="create-account-title">
        {mode === "signup" ? "Create your account" : "Welcome back"}
      </h2>
      <p>
        {mode === "signup"
          ? "Save your plans securely and use FlowHF across your devices."
          : "Sign in to load only the plans and progress connected to your account."}
      </p>
      <div className="auth-tabs">
        <button
          className={mode === "signup" ? "selected" : ""}
          aria-pressed={mode === "signup"}
          onClick={() => {
            setMode("signup");
            setMessage("");
            setConfirmationEmail("");
          }}
        >
          Create account
        </button>
        <button
          className={mode === "signin" ? "selected" : ""}
          aria-pressed={mode === "signin"}
          onClick={() => {
            setMode("signin");
            setMessage("");
            setConfirmationEmail("");
          }}
        >
          Sign in
        </button>
      </div>
      {confirmationEmail ? (
        <section className="email-confirmation" role="status" aria-labelledby="email-confirmation-title">
          <span aria-hidden="true">✉</span>
          <div>
            <h3 id="email-confirmation-title">Confirm your email to finish creating your account</h3>
            <p>
              We sent a confirmation link to <b>{confirmationEmail}</b>. Your FlowHF account will not be ready until you open that email and select <b>Confirm email</b>.
            </p>
            <ol>
              <li>Open the confirmation email from FlowHF.</li>
              <li>Select <b>Confirm email</b> in that message.</li>
              <li>Return to FlowHF and sign in with the password you created.</li>
            </ol>
            <p>
              Don’t see it? Wait a minute, then check Spam, Junk, or Promotions. Your questionnaire answers remain safely on this device while you confirm.
            </p>
            <button
              className="primary"
              type="button"
              onClick={() => {
                setMode("signin");
                setEmail(confirmationEmail);
                setConfirmationEmail("");
              }}
            >
              I confirmed my email — sign in →
            </button>
          </div>
        </section>
      ) : <form onSubmit={submit}>
        {mode === "signup" && (
          <label>
            Full name
            <input
              autoFocus
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Your name"
            />
          </label>
        )}
        <label>
          Email address
          <input
            autoFocus={mode === "signin"}
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
          />
        </label>
        <label>
          Password
          <span className="password-field">
            <input type={showPassword?"text":"password"} autoComplete={mode === "signup" ? "new-password" : "current-password"} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 8 characters" />
            <button type="button" aria-pressed={showPassword} aria-label={showPassword?"Hide password":"Show password"} onClick={()=>setShowPassword(value=>!value)}>{showPassword?"Hide":"Show"}</button>
          </span>
        </label>
        {mode === "signup" && (
          <>
            <label>
              Confirm password
              <span className="password-field">
                <input type={showConfirm?"text":"password"} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="Enter it again" />
                <button type="button" aria-pressed={showConfirm} aria-label={showConfirm?"Hide confirmation password":"Show confirmation password"} onClick={()=>setShowConfirm(value=>!value)}>{showConfirm?"Hide":"Show"}</button>
              </span>
            </label>
            <label className="account-terms">
              <input
                type="checkbox"
                checked={accepted}
                onChange={(e) => setAccepted(e.target.checked)}
              />
              <span>
                I agree to the{" "}
                <a href="/terms" target="_blank">
                  Terms
                </a>{" "}
                and{" "}
                <a href="/privacy" target="_blank">
                  Privacy Notice
                </a>
                .
              </span>
            </label>
          </>
        )}
        {mode === "signin" && (
          <button
            className="forgot-password"
            disabled={busy}
            onClick={() => void sendPasswordReset()}
            type="button"
          >
            Forgot password?
          </button>
        )}
        {message && (
          <p className="account-error auth-message" role="status">
            {message}
          </p>
        )}
        <button
          className="primary account-submit"
          disabled={busy}
          type="submit"
        >
          {busy
            ? "Please wait…"
            : mode === "signup"
              ? "Create account & build my Flow →"
              : "Sign in securely →"}
        </button>
        <small>
          FlowHF uses secure email verification. Your password is handled by the
          authentication service and is never stored in FlowHF browser data.
        </small>
      </form>}
    </>
  );
}

function Header({
  eyebrow,
  title,
  sub,
}: {
  eyebrow?: string;
  title: string;
  sub?: string;
}) {
  return (
    <header className="page-header">
      {eyebrow && <span className="eyebrow">{eyebrow}</span>}
      <h1>{title}</h1>
      {sub && <p>{sub}</p>}
    </header>
  );
}
const localDateKey = (value: Date | string | number = new Date()) => {
  const date = new Date(value);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};
const startOfLocalWeek = (value = new Date()) => {
  const date = new Date(value);
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  return date;
};
const workoutStats = (data: Saved) => {
  const sessions: WorkoutSession[] = projectWorkoutHistory(data.workoutSessions || []).sessions;
  const week = startOfLocalWeek().getTime();
  const thisWeek = sessions.filter(
    (item) => new Date(item.completedAt).getTime() >= week,
  ).length;
  const days = [
    ...new Set(sessions.map((item) => localDateKey(item.completedAt))),
  ]
    .sort()
    .reverse();
  let current = 0;
  const cursor = new Date();
  cursor.setHours(0, 0, 0, 0);
  if (days[0] && days[0] !== localDateKey(cursor)) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (days.includes(localDateKey(cursor))) {
    current++;
    cursor.setDate(cursor.getDate() - 1);
  }
  let best = 0,
    run = 0,
    previous: number | null = null;
  for (const key of [...days].sort()) {
    const time = new Date(`${key}T12:00:00`).getTime();
    run =
      previous !== null && Math.round((time - previous) / 86400000) === 1
        ? run + 1
        : 1;
    best = Math.max(best, run);
    previous = time;
  }
  return {
    completed: sessions.length,
    minutes: Math.round(
      sessions.reduce((sum, item) => sum + item.activeSeconds, 0) / 60,
    ),
    thisWeek,
    currentStreak: current,
    bestStreak: best,
    sessions,
  };
};
function DayAdjuster({data,setData,go,workoutId}:{data:Saved;setData:Dispatch<SetStateAction<Saved>>;go:(s:Screen)=>void;workoutId:string}) {
  const [scenario,setScenario]=useState(''),[choice,setChoice]=useState('rest'),[minutes,setMinutes]=useState('20'),[slot,setSlot]=useState(''),[mealName,setMealName]=useState(''),[through,setThrough]=useState(localDateKey()),[targetDay,setTargetDay]=useState(''),[setup,setSetup]=useState<string[]>([]),[recipeId,setRecipeId]=useState(''),[note,setNote]=useState(''),[message,setMessage]=useState('');
  const [preview,setPreview]=useState<{event:DayAdaptationEvent;signature:string;notice:string;workout:Workout|null}|null>(null);
  const saveLock=useRef(false),today=localDateKey();
  const signature=(state:Saved)=>JSON.stringify({owner:state.profileId,plan:state.plan,prefs:state.mealPrefs,events:state.dayAdaptations,partial:state.partialWorkout});
  const action=scenario==='I skipped a meal' ? 'meal-skipped' : ['I ate something unplanned','I’m going out tonight'].includes(scenario) ? 'meal-changed' : ['Money’s tight','I couldn’t grocery shop'].includes(scenario) ? 'pantry' : scenario==='I’m short on time' ? 'shorten' : scenario==='I can’t get to the gym' ? 'environment' : scenario==='I’m traveling' ? 'travel' : scenario==='I’m sick/injured' ? 'rest' : choice;
  const mealAction=['meal-skipped','meal-changed','pantry'].includes(action);
  const needSetup=['environment','travel'].includes(action),needTime=action==='shorten';
  const active=activeDayEvents(data,today) as DayAdaptationEvent[],suggestion=repeatedDaySuggestion(data);
  const review=()=>{
    try {
      if(!scenario || !data.profileId) throw new Error('Choose what changed today.');
      if(data.partialWorkout && !mealAction && !['rest','simplify'].includes(action)) throw new Error('Resume or end your unfinished workout before changing today’s training.');
      if(mealAction && slot==='') throw new Error('Choose the meal period that changed.');
      if(action==='meal-changed' && !mealName.trim()) throw new Error('Describe the unplanned meal or going-out plan. Nutrition can remain unknown.');
      if(action==='reschedule') {
        const occupied=workoutOverlay(data,targetDay,baseWorkoutForDay(data.plan,targetDay)).workout;
        if(occupied && occupied.id!==workoutId) throw new Error('A workout already occupies that date. Choose a rest day; Flow will not stack full workouts.');
      }
      const id=newPrivateId('day-adjustment');
      const event:DayAdaptationEvent={id,ownerId:data.profileId,type:scenario,action,subsystem:mealAction ? 'meal' : ['travel','simplify'].includes(action) ? 'day' : 'workout',timestamp:new Date().toISOString(),timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone,from:today,through:action==='travel' ? through : today,mode:'temporary',originalRef:mealAction ? null : workoutId,adaptedRef:`day:${id}`,resolved:false,...(note.trim() ? {note:note.trim()} : {}),...(needTime ? {minutes:Number(minutes)} : {}),...(needSetup ? {environments:setup} : {}),...(mealAction ? {mealSlot:Number(slot)} : {}),...(action==='meal-changed' ? {mealName:mealName.trim()} : {}),...(action==='pantry' && recipeId ? {recipeId} : {}),...(action==='reschedule' ? {targetDay} : {})};
      const next=appendDayEvent(data,event) as Saved;
      const result=workoutOverlay(next,today,selectedWorkoutRecord(next.plan,workoutId));
      const meal=mealAction ? mealOverlay(next,today,Number(slot)) : null;
      setPreview({event,signature:signature(data),notice:meal?.notice || result.notice,workout:mealAction ? null : result.workout as Workout|null});setMessage('');
    } catch(error){setPreview(null);setMessage(error instanceof Error ? error.message : 'This adjustment needs review.');}
  };
  const confirm=()=>{
    if(!preview || saveLock.current) return;
    if(signature(data)!==preview.signature){setPreview(null);setMessage('Your plan or preferences changed. Review again; nothing was changed.');return;}
    saveLock.current=true;
    setData(current=>{
      if(signature(current)!==preview.signature){queueMicrotask(()=>setMessage('Another change finished first. Review again; nothing was changed.'));return current;}
      const next=appendDayEvent(current,preview.event) as Saved;
      queueMicrotask(()=>{setMessage('Temporary adjustment added. Account sync is pending; your base Flow is unchanged.');void trackProductEvent('adjust_my_day_used',{reason:preview.event.action});});return next;
    });setPreview(null);saveLock.current=false;
  };
  const resume=(id:string)=>{
    try {const next=resolveDayEvent(data,id) as Saved;setData(next);setPreview(null);setMessage('Returned to normal Flow locally. Your original plan was not rewritten.');}
    catch(error){setMessage(error instanceof Error ? error.message : 'Resume or end your unfinished workout first.');}
  };
  return <section className="day-adjuster">
    <details><summary>Adjust My Day · Life Happened</summary><p>A temporary change, not a restart. Your saved Flow stays intact. Newer adjustments take precedence where they overlap.</p>
      <form className="progress-record-form" onChange={()=>setPreview(null)} onSubmit={event=>{event.preventDefault();review();}}>
        <label htmlFor="day-scenario">What changed today?</label><select id="day-scenario" required value={scenario} onChange={e=>{setScenario(e.target.value);setChoice(e.target.value==='Everything went sideways' ? 'simplify' : 'rest');}}><option value="">Choose a situation</option>{DAY_SCENARIOS.map(item=><option key={item}>{item}</option>)}</select>
        {['I’m exhausted','Everything went sideways'].includes(scenario) && <><label htmlFor="day-recovery">How would you like to adjust?</label><select id="day-recovery" value={choice} onChange={e=>setChoice(e.target.value)}><option value="rest">Rest / skip and continue</option><option value="recovery">Lighter reviewed movement</option><option value="shorten">Shorten today’s workout</option>{scenario==='Everything went sideways' && <><option value="simplify">Just get me through today</option><option value="reschedule">Move missed workout / swap with a rest day</option></>}</select></>}
        {needTime && <><label htmlFor="day-minutes">Minutes available</label><input id="day-minutes" type="number" min="5" max="180" step="1" required value={minutes} onChange={e=>setMinutes(e.target.value)} /></>}
        {needSetup && <fieldset><legend>Today’s actual environment and equipment</legend>{['Home','Standing only','Chair','Floor','Bed','Outdoors','Water / pool','Bodyweight','Resistance bands','Dumbbells','Machines'].map(item=><label key={item}><input type="checkbox" checked={setup.includes(item)} onChange={()=>setSetup(current=>current.includes(item) ? current.filter(v=>v!==item) : [...current,item])}/>{item}</label>)}</fieldset>}
        {action==='travel' && <><label htmlFor="day-travel-end">Travel ends</label><input id="day-travel-end" type="date" min={today} max={addCivilDays(today,60)} required value={through} onChange={e=>setThrough(e.target.value)} /><small>Workout setup is temporary. Travel food availability is not assumed; unknown meal context remains unchanged until confirmed.</small></>}
        {action==='reschedule' && <><label htmlFor="day-target">Next available rest day</label><input id="day-target" type="date" min={addCivilDays(today,1)} max={addCivilDays(today,14)} required value={targetDay} onChange={e=>setTargetDay(e.target.value)} /><small>No stacked workouts or duplicate completions.</small></>}
        {mealAction && <><label htmlFor="day-meal-slot">Which meal period?</label><select id="day-meal-slot" required value={slot} onChange={e=>setSlot(e.target.value)}><option value="">Choose a meal</option>{['Breakfast','Lunch','Dinner','Snack','Second snack','Sweet treat'].map((item,index)=><option key={item} value={index}>{item}</option>)}</select></>}
        {action==='meal-changed' && <><label htmlFor="day-meal-name">What changed / what are you eating?</label><input id="day-meal-name" maxLength={120} required value={mealName} onChange={e=>setMealName(e.target.value)} /><small>Unknown nutrition stays unknown. Use Food’s meal logger to enter confirmed label values; Flow won’t invent restaurant macros.</small></>}
        {action==='pantry' && <><label htmlFor="day-pantry-recipe">Saved recipe to check against confirmed pantry quantities (optional)</label><select id="day-pantry-recipe" value={recipeId} onChange={e=>setRecipeId(e.target.value)}><option value="">Check availability without choosing a recipe</option>{[...(data.userRecipes || []),...(data.mealPrefs?.addedRecipes || [])].map(recipe=><option key={recipe.id} value={recipe.id}>{recipe.title}</option>)}</select><small>Unmeasured pantry names do not prove there’s enough for your household. No pantry stock is changed by opening this.</small></>}
        {scenario==='I’m sick/injured' && <p>Pause training and follow individualized clinician guidance. Flow cannot diagnose or invent safe movements for an unknown illness or injury.</p>}
        {action==='simplify' && <p>Keep today manageable: recovery, the easiest confirmed meal available, and hydration within your own guidance. No fluid target was entered here, so Flow will not invent one.</p>}
        <label htmlFor="day-note">Optional note</label><textarea id="day-note" maxLength={2000} value={note} onChange={e=>setNote(e.target.value)}/><button type="submit" disabled={!scenario}>Review temporary adjustment</button>
      </form>
      {preview && <div role="status"><h3>Just today / temporary{action==='travel' ? ` through ${through}` : ''}</h3><p>{preview.notice}</p>{preview.workout && <p>{preview.workout.title} · {preview.workout.duration} minutes planned · {preview.workout.exercises.length} reviewed movements</p>}<button className="primary" onClick={confirm}>Confirm temporary adjustment</button><button onClick={()=>setPreview(null)}>Keep my current day</button></div>}
      <button onClick={()=>go('builder')}>Change My Flow permanently · review existing preferences</button><small>No permanent change is applied automatically.</small>
    </details>
    {active.length>0 && <div><h3>Temporary changes active today</h3><button onClick={()=>{try{let next=data;for(const event of active) next=resolveDayEvent(next,event.id) as Saved;setData(next);setPreview(null);setMessage('Normal Flow restored locally; all adjustments active today resolved. Original plans and preferences remain unchanged.');}catch(error){setMessage(error instanceof Error ? error.message : 'End or resume your unfinished workout first.');}}}>Resume Normal Flow</button>{active.map(event=><div key={event.id}><p>{event.type} · {event.from}{event.through!==event.from ? `–${event.through}` : ''}</p><button onClick={()=>resume(event.id)}>Undo this adjustment</button></div>)}</div>}
    {suggestion && <p>{suggestion} <button onClick={()=>go('builder')}>Review preferences</button></p>}
    {message && <p role="status" aria-live="polite">{message}</p>}
  </section>;
}

function Home({ data,setData, go, startWorkout }: { data: Saved;setData:Dispatch<SetStateAction<Saved>>; go: (s: Screen) => void; startWorkout: (id: string) => void }) {
  const foodCue=mealSavingsHomeCue(data,data.profileId);
  const stats = workoutStats(data),
    baseWorkout =
      data.plan.find(
        (workout, index) =>
          (workout.id || `legacy-${index}`) === data.activeWorkoutId,
      ) || data.plan[0];
  const overlay=workoutOverlay(data,localDateKey(),{...baseWorkout,id:workoutRecordKey(baseWorkout,data.plan.indexOf(baseWorkout))});
  const todayWorkout=overlay.workout as Workout | null;
  const latestCheckin = data.checkins.at(-1),
    previousCheckin = data.checkins.at(-2);
  return (
    <div className="page home">
      <div className="topbar">
        <span className="date">
          {new Date()
            .toLocaleDateString(undefined, {
              weekday: "long",
              month: "long",
              day: "numeric",
              year: "numeric",
            })
            .toUpperCase()}
        </span>
        <span className="bell" aria-hidden="true">
          ♢<i></i>
        </span>
      </div>
      <section className="welcome">
        <div>
          <p>
            Good morning{data.name ? `, ${data.name}` : ""} <span>☀</span>
          </p>
          <h1>
            Ready to find your <em>flow?</em>
          </h1>
          <p className="lede">
            Your body is unique. Your movement should be too.
          </p>
        </div>
        <div className="week-pill">
          <span>THIS WEEK</span>
          <b>
            {Math.min(stats.thisWeek, data.days)}{" "}
            <small>of {data.days} flows</small>
          </b>
          <i>
            <u style={{ width: "100%" }} />
          </i>
        </div>
      </section>
      {foodCue && <section className="meal-savings-panel"><h3>Food heads-up</h3><p>{foodCue}</p><button onClick={()=>go('meals')}>Review Food</button></section>}
      {data.lastReceipt?.paid && (
        <section className="purchase-confirmation">
          <span>✓</span>
          <div>
            <b>{data.lastReceipt.mode==='test'?'Sandbox payment confirmed':'Payment confirmed'}</b>
            <small>{hasActiveSubscription(data)?'Flow+ access confirmed':'Membership access is awaiting server confirmation.'}</small>
            <p>
              {data.lastReceipt.invoiceNumber
                ? `Invoice ${data.lastReceipt.invoiceNumber} · `
                : ""}
              Paid total: {data.lastReceipt.amountTotal==null || !data.lastReceipt.currency?'Amount not available':(data.lastReceipt.amountTotal / 100).toLocaleString(undefined, {
                style: "currency",
                currency: data.lastReceipt.currency,
              })}{" "}
              {data.lastReceipt.customerEmail
                ? ` · ${data.lastReceipt.customerEmail}`
                : ""}
            </p>
          </div>
          <div>
            {data.lastReceipt.hostedInvoiceUrl && (
              <a
                href={data.lastReceipt.hostedInvoiceUrl}
                target="_blank"
                rel="noreferrer"
              >
                View invoice
              </a>
            )}
            {data.lastReceipt.invoicePdf && (
              <a
                href={data.lastReceipt.invoicePdf}
                target="_blank"
                rel="noreferrer"
              >
                Download PDF
              </a>
            )}
          </div>
        </section>
      )}
      <DayAdjuster data={data} setData={setData} go={go} workoutId={workoutRecordKey(baseWorkout,data.plan.indexOf(baseWorkout))} />
      {overlay.notice && <p role="status">{overlay.notice}</p>}
      {todayWorkout ? <section className="today-card">
        <div className="today-copy">
          <span className="soft-label">TODAY’S FLOW</span>
          <h2>{todayWorkout.title}</h2>
          <p>
            <span>◷ {todayWorkout.duration} min planned</span>
            <span>◎ {data.experience}</span>
            <span>⌁ {data.environments[0]}</span>
          </p>
          <div className="focus">
            <span>MAIN FOCUS</span>
            {todayWorkout.focus
              .split("·")
              .slice(0, 2)
              .map((focus, index) => (
                <div key={focus}>
                  <b>{index + 1}</b>
                  <p>
                    <strong>{focus.trim()}</strong>
                    <small>From your saved plan choices</small>
                  </p>
                </div>
              ))}
          </div>
          <div className="today-start-actions">
            <button className="primary" onClick={() => startWorkout(todayWorkout.baseWorkoutId || workoutRecordKey(baseWorkout,data.plan.indexOf(baseWorkout)))}>
              ▶ &nbsp; Start workout <span>→</span>
            </button>
            <button className="run-start-button" onClick={() => go("run")}>
              ↟ &nbsp; Free run <span>GPS distance + speed</span>
            </button>
            <button
              className="run-start-button"
              onClick={() => go("custom-workout")}
            >
              ＋ &nbsp; Build my own <span>Exercises + equipment</span>
            </button>
          </div>
        </div>
        <div className="orb">
          <span>FLOW 01</span>
          <b>{todayWorkout.duration}</b>
          <small>MINUTES</small>
          <i></i>
        </div>
      </section> : <section className="today-card"><div className="today-copy"><span className="soft-label">TODAY’S FLOW</span><h2>Space to recover</h2><p>{overlay.notice}</p><button onClick={()=>go('profile')}>Review my preferences</button></div></section>}
      <section className="stats">
        <div>
          <span className="stat-icon mint">↟</span>
          <p>
            <small>CURRENT STREAK</small>
            <b>
              {stats.currentStreak} days{" "}
              <i>
                {stats.bestStreak
                  ? `Best: ${stats.bestStreak}`
                  : "No completed streak yet"}
              </i>
            </b>
          </p>
        </div>
        <div>
          <span className="stat-icon lilac">✓</span>
          <p>
            <small>FLOWS COMPLETED</small>
            <b>
              {stats.completed} <i>All completed sessions</i>
            </b>
          </p>
        </div>
        <div>
          <span className="stat-icon peach">♡</span>
          <p>
            <small>BODY HAPPINESS</small>
            <b>
              {latestCheckin ? `${latestCheckin.score}/10` : "No data yet"}{" "}
              <i>
                {latestCheckin && previousCheckin
                  ? `${latestCheckin.score - previousCheckin.score >= 0 ? "+" : ""}${latestCheckin.score - previousCheckin.score} since prior check-in`
                  : "Add a check-in"}
              </i>
            </b>
          </p>
        </div>
      </section>
      <div className="grid-2">
        <section className="panel next">
          <div className="section-title">
            <div>
              <span>UP NEXT</span>
              <h3>Your week in motion</h3>
            </div>
            <button onClick={() => go("plan")}>View plan →</button>
          </div>
          {data.plan.slice(1).map((w, i) => (
            <button
              className="next-row"
              key={w.title}
              onClick={() => go("plan")}
            >
              <span className="day">
                <b>
                  {new Date(Date.now() + (i + 1) * 86400000)
                    .toLocaleDateString(undefined, { weekday: "short" })
                    .toUpperCase()}
                </b>
                <strong>
                  {new Date(Date.now() + (i + 1) * 86400000).getDate()}
                </strong>
              </span>
              <span>
                <b>{w.title}</b>
                <small>{w.focus}</small>
              </span>
              <span className="duration">{w.duration} min &nbsp;›</span>
            </button>
          ))}
        </section>
        <section className="panel progress-card">
          <div className="section-title">
            <div>
              <span>RECENT PROGRESS</span>
              <h3>You’re building momentum</h3>
            </div>
          </div>
          <div className="progress-feature">
            <span>↗</span>
            <p>
              <b>
                {stats.completed
                  ? `${stats.completed} completed`
                  : "No data yet"}
              </b>
              <strong>Workout progress</strong>
              <small>
                {stats.completed
                  ? `${stats.minutes} actual active minutes recorded`
                  : "Complete a workout to establish your baseline."}
              </small>
            </p>
          </div>
          {isOwnerProfile(data) && (
            <div className="balance">
              <strong>
                {explicitAsymmetry(data)
                  ? "Balance will appear after your side-specific sets are recorded"
                  : "No side adjustment selected"}
                <small> No estimated measurements are shown.</small>
              </strong>
            </div>
          )}
        </section>
      </div>
      <section className="home-meal">
        <div className="meal-orb">♧</div>
        <div>
          <span>NOURISH YOUR FLOW</span>
          <h3>Meals built around foods you actually like</h3>
          <p>
            Choose favorites, skip the foods you can’t stand, and keep health
            needs in view.
          </p>
        </div>
        <button onClick={() => go("meals")}>
          {data.mealPrefs ? "View meal plan" : "Build my meal plan"} →
        </button>
      </section>
      <section className="checkin-banner">
        <div>
          <span>♡</span>
          <p>
            <b>How are you feeling in your body today?</b>
            <small>A quick check-in helps Flow adapt to you.</small>
          </p>
        </div>
        <button onClick={() => go("progress")}>
          Check in <span>→</span>
        </button>
      </section>
      <p className="footer-quote">
        Fitness that adapts to <em>you.</em> &nbsp;·&nbsp; Flow Fitness
      </p>
    </div>
  );
}

function useLocalMediaURLs() {
  const pool=useRef(createMediaURLPool((file:Blob)=>URL.createObjectURL(file),(url:string)=>URL.revokeObjectURL(url)));
  useEffect(()=>{
    pool.current=createMediaURLPool((file:Blob)=>URL.createObjectURL(file),(url:string)=>URL.revokeObjectURL(url));
    return ()=>pool.current.close();
  },[]);
  return (file:Blob)=>pool.current.create(file);
}

function useMediaLifetime(){
  const lifetime=useRef(createMediaLifetime());
  useEffect(()=>{lifetime.current=createMediaLifetime();return()=>lifetime.current.close();},[]);
  return ()=>lifetime.current.capture();
}

function Builder({
  data,
  setData,
  go,
}: {
  data: Saved;
  setData: Dispatch<SetStateAction<Saved>>;
  go: (s: Screen) => void;
}) {
  const createMediaUrl=useLocalMediaURLs();
  const captureMediaRequest=useMediaLifetime();
  const [step, setStep] = useState(() =>
    completedOnboarding(data)
      ? 1
      : Math.min(20, Math.max(1, data.onboardingStep || 1)),
  );
  const [draft, setDraft] = useState(data);
  const [bodyMedia, setBodyMedia] = useState<
    { url: string; type: string; name: string }[]
  >([]);
  const [onboardingKitchenPhotos, setOnboardingKitchenPhotos] = useState<
    { url: string; name: string; file: File }[]
  >([]);
  const [onboardingKitchenAnalysis, setOnboardingKitchenAnalysis] = useState<{
    items: KitchenDetection[];
    notes: string[];
  } | null>(null);
  const [onboardingKitchenAnalyzing, setOnboardingKitchenAnalyzing] =
    useState(false);
  const [onboardingKitchenMessage, setOnboardingKitchenMessage] = useState("");
  useEffect(() => {
    const timer = setTimeout(
      () =>
        setData((current) => {
          const workoutChoicesChanged =
            current.onboarded &&
            workoutSelectionKey(current) !== workoutSelectionKey(draft);
          return {
            ...current,
            ...draft,
            plan: workoutChoicesChanged
              ? generateVisualPlan(draft)
              : current.plan,
            resultsGenerated: workoutChoicesChanged
              ? true
              : current.resultsGenerated,
            accountCreated: current.accountCreated,
            accountEmail: current.accountEmail,
            profileId: current.profileId || draft.profileId,
            subscriptionStatus:
              current.subscriptionStatus || draft.subscriptionStatus,
            subscriptionTier:
              current.subscriptionTier || draft.subscriptionTier,
          };
        }),
      200,
    );
    return () => clearTimeout(timer);
  }, [draft, setData]);
  const generatedPlan = useMemo(() => generateVisualPlan(draft), [draft]);
  const mealDraft = draft.mealPrefs || defaultMeals;
  const builderTargetDays = mealDraft.targetDate
    ? Math.max(
        0,
        Math.ceil(
          (new Date(`${mealDraft.targetDate}T12:00:00`).getTime() -
            Date.now()) /
            86400000,
        ),
      )
    : 0;
  const builderTargetWeeks = builderTargetDays
    ? Math.max(1, Math.ceil(builderTargetDays / 7))
    : 0;
  const builderWeightChange =
    mealDraft.weight && mealDraft.goalWeight
      ? Math.abs(mealDraft.weight - mealDraft.goalWeight)
      : 0;
  const builderWeeklyChange =
    builderWeightChange && builderTargetWeeks
      ? builderWeightChange / builderTargetWeeks
      : 0;
  const updateMeal = (changes: Partial<MealPrefs>) =>
    setDraft({ ...draft, mealPrefs: { ...mealDraft, ...changes } });
  const setBuilderDietPattern = (dietPattern: DietPattern) => {
    const allowed = compatibleFoods(dietPattern);
    updateMeal({
      dietPattern,
      likes: mealDraft.likes.filter((food) => allowed.has(food)),
      dislikes: mealDraft.dislikes.filter((food) => allowed.has(food)),
    });
  };
  const toggleMealFood = (food: string) => {
    const liked = mealDraft.likes.includes(food);
    const disliked = mealDraft.dislikes.includes(food);
    updateMeal({
      likes: liked
        ? mealDraft.likes.filter((x) => x !== food)
        : disliked
          ? mealDraft.likes
          : [...mealDraft.likes, food],
      dislikes: liked
        ? [...mealDraft.dislikes, food]
        : disliked
          ? mealDraft.dislikes.filter((x) => x !== food)
          : mealDraft.dislikes,
    });
  };
  const customMacrosValid =
    mealDraft.macroApproach !== "custom" ||
    [mealDraft.customProtein, mealDraft.customCarbs, mealDraft.customFat].every(
      (value) =>
        typeof value === "number" && Number.isFinite(value) && value >= 0,
    );
  const suppliedWeightsValid =
    (!mealDraft.weight || (mealDraft.weight > 0 && !!mealDraft.weightUnit)) &&
    (!mealDraft.goalWeight ||
      (mealDraft.goalWeight > 0 && !!mealDraft.weightUnit));
  const suppliedDateValid =
    !mealDraft.targetDate ||
    new Date(`${mealDraft.targetDate}T23:59:59`).getTime() >= Date.now();
  const bodyInputsValid =
    !!mealDraft.age &&
    mealDraft.age >= 13 &&
    mealDraft.age <= 100 &&
    !!mealDraft.height &&
    !!mealDraft.heightUnit &&
    (mealDraft.heightUnit === "cm"
      ? mealDraft.height >= 100 && mealDraft.height <= 250
      : mealDraft.height >= 40 && mealDraft.height <= 98) &&
    !!mealDraft.mobilityLevel;
  const medicalNutritionSafety = validateMedicalNutrition(
    mealDraft.medicalRestrictions,
    mealDraft.clinicianNutritionGuidance,
  );
  const ageFieldInvalid = mealDraft.age != null &&
    (!Number.isFinite(mealDraft.age) || mealDraft.age < 13 || mealDraft.age > 100);
  const heightFieldInvalid = mealDraft.height != null &&
    (!Number.isFinite(mealDraft.height) || !mealDraft.heightUnit ||
      (mealDraft.heightUnit === "cm"
        ? mealDraft.height < 100 || mealDraft.height > 250
        : mealDraft.height < 40 || mealDraft.height > 98));
  const planSafety = validatePlanSafety(mealDraft);
  const currentWeightError=validateWeight(mealDraft.weight,mealDraft.weightUnit,'Current weight').message;
  const goalWeightError=validateWeight(mealDraft.goalWeight,mealDraft.weightUnit,'Goal weight').message;
  const macroFieldError=(key:'protein'|'carbs'|'fat',value:number|undefined)=>{
    const bounds=CUSTOM_MACRO_BOUNDS[key];
    return value==null?`Enter a ${key} target.`:!Number.isFinite(value) || value<bounds.min || value>bounds.max?`${key[0].toUpperCase()+key.slice(1)} must be between ${bounds.min}g and ${bounds.max}g.`:null;
  };
  const proteinFieldError=macroFieldError('protein',mealDraft.customProtein),carbsFieldError=macroFieldError('carbs',mealDraft.customCarbs),fatFieldError=macroFieldError('fat',mealDraft.customFat);
  const canContinue =
    step === 1
      ? !!draft.goal.trim()
      : step === 2
        ? draft.environments.length > 0
        : step === 3
          ? !!draft.sex &&
            !!draft.activity &&
            !!draft.experience &&
            bodyInputsValid
          : step === 4
            ? !!draft.goalStyle
            : step === 5
              ? draft.days > 0
              : step === 6
                ? !!mealDraft.dietPattern
                : step === 17
                  ? medicalNutritionSafety.valid
                  : step === 16
                    ? (mealDraft.appliances?.length || 0) > 0
                    : step === 18
                      ? !!mealDraft.style && mealDraft.mealsPerDay > 0
                      : step === 19
                        ? !!mealDraft.macroGoal &&
                          !!mealDraft.macroApproach &&
                          customMacrosValid &&
                          suppliedWeightsValid &&
                          suppliedDateValid &&
                          planSafety.valid
                        : true;
  const persistOnboarding = async (value: Saved) => {
    if (!supabase) return;
    const user = (await supabase.auth.getUser()).data.user;
    if (!user) return;
    const owned = {
      ...value,
      accountCreated: true,
      accountEmail: user.email,
      profileId: user.id,
    };
    await supabase.from("flowhf_user_state").upsert(
      {
        user_id: user.id,
        state: owned,
        onboarding_completed: completedOnboarding(owned),
        onboarding_step: owned.onboardingStep || 1,
        state_version: Date.now(),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id" },
    );
  };
  const next = async () => {
    if (!canContinue) return;
    if (step < 20) {
      if(step===1) void trackProductEvent("onboarding_started",{screen:"builder"});
      const updated = { ...draft, onboardingStep: step + 1 };
      setDraft(updated);
      setStep(step + 1);
      await persistOnboarding(updated);
      return;
    }
    const completed = {
      ...draft,
      plan: generatedPlan,
      onboarded: true,
      onboardingCompleted: true,
      onboardingStep: 20,
      resultsGenerated: true,
      subscriptionStatus: draft.subscriptionStatus || "none",
    };
    setData(completed);
    await persistOnboarding(completed);
    await trackProductEvent("onboarding_completed",{screen:"builder"});
    await trackProductEvent("plan_generated",{screen:"builder"});
    go("subscribe");
  };
  return (
    <div className="page builder">
      <Header
        eyebrow={`STEP ${step} OF 20`}
        title={
          step === 6
            ? "How do you like to eat?"
            : step >= 7 && step <= 14
              ? `Foods you enjoy · ${foodGroups[step - 6].name}`
              : [
                  "Tell Flow what you want",
                  "Where do you like to move?",
                  "Meet your starting point",
                  "Choose your goal style",
                  "Make it yours",
                ][step - 1] ||
                [
                  "Add your own foods",
                  "What is in your kitchen?",
                  "Health, allergies & needs",
                  "Shape your meal routine",
                  "Set your nutrition goal",
                  "Meet your Flow",
                ][step - 15]
        }
        sub="Simple answers are enough. You can change anything later."
      />
      {data.onboarded && (
        <section className="saved-plan-options">
          <div>
            <span>✓ YOUR SAVED CHOICES ARE LOADED</span>
            <p>
              Change only what you want. Any new or changed workout selection
              automatically replaces your previous generated plan so it matches
              your current choices.
            </p>
          </div>
          <button onClick={() => go("plan")}>Done editing → My Plan</button>
        </section>
      )}
      <div className="stepper" role="progressbar" aria-label="Onboarding progress" aria-valuemin={1} aria-valuemax={20} aria-valuenow={step} aria-valuetext={`Step ${step} of 20`}>
        {Array.from({ length: 20 }, (_, index) => index + 1).map((x) => (
          <i key={x} className={x <= step ? "done" : ""} />
        ))}
      </div>
      <div className="form-card">
        +{" "}
        {step === 1 && (
          <>
            <label className="field-label" htmlFor="onboarding-goal">
              Describe what you want in your own words
            </label>
            <textarea
              id="onboarding-goal"
              value={draft.goal}
              onChange={(e) => setDraft({ ...draft, goal: e.target.value })}
              rows={5}
            />
            <p className="helper">
              Try: “I want to strengthen my core, improve my posture, and feel
              more energetic.”
            </p>
            <div className="notice">
              ✦{" "}
              <span>
                <b>Flow understands everyday language.</b>
                <small>
                  We’ll turn this into clear, realistic areas and goals—no
                  fitness vocabulary needed.
                </small>
              </span>
            </div>
            <section className="body-review">
              <div className="body-review-head">
                <span>OPTIONAL</span>
                <h3>Show Flow what you mean</h3>
                <p>
                  Add front, side, or back photos—or a short movement video—then
                  choose the areas you want your plan to address. Files stay on
                  this device in the prototype and are not saved after the page
                  closes.
                </p>
              </div>
              <div className="body-media-actions">
                <label className="media-upload">
                  <input
                    type="file"
                    accept="image/*,video/*"
                    multiple
                    onChange={(e) => {
                      const files = Array.from(e.target.files || []);
                      setBodyMedia((old) => [
                        ...old,
                        ...files.map((file) => ({
                          url: createMediaUrl(file),
                          type: file.type,
                          name: file.name,
                        })),
                      ]);
                      e.currentTarget.value = "";
                    }}
                  />
                  <span>↑ Upload photos or videos</span>
                  <small>
                    Choose existing files from Photos, Files, Google Photos,
                    iCloud, or your device gallery.
                  </small>
                </label>
                <label className="media-upload camera-upload">
                  <input
                    type="file"
                    accept="image/*,video/*"
                    capture="environment"
                    onChange={(e) => {
                      const files = Array.from(e.target.files || []);
                      setBodyMedia((old) => [
                        ...old,
                        ...files.map((file) => ({
                          url: createMediaUrl(file),
                          type: file.type,
                          name: file.name,
                        })),
                      ]);
                      e.currentTarget.value = "";
                    }}
                  />
                  <span>◎ Take a new photo or video</span>
                  <small>
                    Open your device camera when you want to capture something
                    new.
                  </small>
                </label>
              </div>
              {bodyMedia.length > 0 && (
                <div className="body-media-grid">
                  {bodyMedia.map((m, i) => (
                    <div key={m.url}>
                      {m.type.startsWith("video") ? (
                        <video src={m.url} controls playsInline />
                      ) : (
                        <img src={m.url} alt={`Body goal reference ${i + 1}`} />
                      )}
                      <button
                        aria-label={`Remove ${m.name}`}
                        onClick={() =>
                          setBodyMedia((x) => x.filter((_, n) => n !== i))
                        }
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <b className="area-label">
                Which areas would you like to work on?
              </b>
              <div className="body-area-chips">
                {[
                  "Shoulders",
                  "Upper back",
                  "Lower back",
                  "Chest",
                  "Arms",
                  "Waist/Core",
                  "Hips/Glutes",
                  "Thighs",
                  "Knees",
                  "Calves",
                  "Posture",
                  "Balance",
                ].map((area) => (
                  <button
                    key={area}
                    aria-pressed={(draft.bodyAreas || []).includes(area)}
                    className={
                      (draft.bodyAreas || []).includes(area) ? "selected" : ""
                    }
                    onClick={() =>
                      setDraft({
                        ...draft,
                        bodyAreas: (draft.bodyAreas || []).includes(area)
                          ? (draft.bodyAreas || []).filter((x) => x !== area)
                          : [...(draft.bodyAreas || []), area],
                      })
                    }
                  >
                    {area}
                  </button>
                ))}
              </div>
              <label className="field-label" htmlFor="onboarding-meaningful-change">
                What change would feel meaningful?
              </label>
              <textarea
                id="onboarding-meaningful-change"
                rows={3}
                placeholder="For example: improve posture, build strength, feel more balanced…"
                value={draft.bodyReviewNotes || ""}
                onChange={(e) =>
                  setDraft({ ...draft, bodyReviewNotes: e.target.value })
                }
              />
              <p className="body-safety">
                Flow uses your selected goals to personalize fitness guidance.
                It does not diagnose conditions or judge your appearance. New
                weakness, numbness, severe pain, or rapid unexplained one-sided
                muscle loss should be professionally evaluated.
              </p>
            </section>
          </>
        )}
        {step === 2 && (
          <div className="choice-grid">
            {environments.map((x) => (
              <button
                key={x}
                className={draft.environments.includes(x) ? "selected" : ""}
                aria-pressed={draft.environments.includes(x)}
                onClick={() =>
                  setDraft({
                    ...draft,
                    environments: draft.environments.includes(x)
                      ? draft.environments.filter((y) => y !== x)
                      : [...draft.environments, x],
                  })
                }
              >
                <span>
                  {x === "Water / pool" ? "≈" : x === "Home" ? "⌂" : "○"}
                </span>
                {x}
              </button>
            ))}
          </div>
        )}
        {step === 3 && (
          <>
            <Choice
              title="Which should Flow consider for your training?"
              options={["Woman", "Man", "Prefer not to say"]}
              value={draft.sex || ""}
              set={(sex) => setDraft({ ...draft, sex: sex as Saved["sex"] })}
            />
            <p className="helper">
              This helps Flow tailor anatomy-aware technique and recovery
              guidance. Your actual goals, ability, health needs, and
              preferences still lead the plan.
            </p>
            <Choice
              title="Current activity"
              options={[
                "Sedentary",
                "Lightly active",
                "Moderately active",
                "Active",
                "Very active",
              ]}
              value={draft.activity}
              set={(activity) => setDraft({ ...draft, activity })}
            />
            <Choice
              title="Exercise experience"
              options={[
                "Completely new to exercise",
                "Beginner",
                "Intermediate",
                "Advanced",
              ]}
              value={draft.experience}
              set={(experience) => setDraft({ ...draft, experience })}
            />
            <div className="personalization-grid">
              <label>
                Age
                <input
                  type="number"
                  min="13"
                  max="100"
                  aria-invalid={ageFieldInvalid}
                  aria-describedby={ageFieldInvalid ? "onboarding-age-error" : undefined}
                  value={mealDraft.age ?? ""}
                  onChange={(e) =>
                    updateMeal({ age: optionalNumber(e.target.value) })
                  }
                />
                {ageFieldInvalid && <small id="onboarding-age-error" role="status">Enter an age from 13 to 100.</small>}
              </label>
              <label>
                Height
                <div className="weight-input">
                  <input
                    type="number"
                    min={mealDraft.heightUnit === "cm" ? 100 : 40}
                    aria-label="Height"
                    aria-invalid={heightFieldInvalid}
                    aria-describedby={heightFieldInvalid ? "onboarding-height-error" : undefined}
                    max={mealDraft.heightUnit === "cm" ? 250 : 98}
                    value={mealDraft.height ?? ""}
                    onChange={(e) =>
                      updateMeal({ height: optionalNumber(e.target.value) })
                    }
                  />
                  <select
                    aria-label="Height unit"
                    value={mealDraft.heightUnit || ""}
                    onChange={(e) =>
                      updateMeal({ heightUnit: e.target.value as "in" | "cm" })
                    }
                  >
                    <option value="" disabled>
                      Unit
                    </option>
                    <option value="in">in</option>
                    <option value="cm">cm</option>
                  </select>
                </div>
                {heightFieldInvalid && <small id="onboarding-height-error" role="status">Choose a height unit and enter 100–250 cm or 40–98 inches.</small>}
              </label>
            </div>
            <Choice
              title="Mobility level"
              options={[
                "Full mobility",
                "Some limitations",
                "Chair preferred",
                "Bed-based",
              ]}
              value={mealDraft.mobilityLevel || ""}
              set={(mobilityLevel) =>
                updateMeal({
                  mobilityLevel: mobilityLevel as MealPrefs["mobilityLevel"],
                })
              }
            />
            {draft.sex === "Woman" && (
              <Choice
                title="Pregnancy or postpartum status"
                options={[
                  "Not applicable",
                  "Pregnant",
                  "Postpartum",
                  "Prefer not to say",
                ]}
                value={mealDraft.pregnancyStatus || ""}
                set={(pregnancyStatus) =>
                  updateMeal({
                    pregnancyStatus:
                      pregnancyStatus as MealPrefs["pregnancyStatus"],
                  })
                }
              />
            )}
            <label className="field-label" htmlFor="onboarding-movement-limitations">
              Injuries, pain, balance limitations, disability, or movements to
              avoid
            </label>
            <textarea
              id="onboarding-movement-limitations"
              rows={3}
              value={mealDraft.movementsToAvoid || ""}
              onChange={(e) => updateMeal({ movementsToAvoid: e.target.value })}
              placeholder="Optional—describe what should be avoided or modified"
            />
          </>
        )}
        {step === 4 && (
          <div className="goal-style">
            <button
              className={draft.goalStyle === "happiness" ? "selected" : ""}
              aria-pressed={draft.goalStyle === "happiness"}
              onClick={() => setDraft({ ...draft, goalStyle: "happiness" })}
            >
              <span>♡</span>
              <b>Body happiness</b>
              <small>
                Progress without a deadline. Focus on strength, confidence,
                comfort and joy.
              </small>
            </button>
            <button
              className={draft.goalStyle === "date" ? "selected" : ""}
              aria-pressed={draft.goalStyle === "date"}
              onClick={() => setDraft({ ...draft, goalStyle: "date" })}
            >
              <span>◷</span>
              <b>Target date</b>
              <small>
                Use phases, milestones and check-ins—without unrealistic
                promises.
              </small>
            </button>
          </div>
        )}
        {step === 5 && (
          <>
            <label className="field-label">Workouts per week</label>
            <div className="day-picker">
              {[2, 3, 4, 5].map((x) => (
                <button
                  className={draft.days === x ? "selected" : ""}
                  aria-pressed={draft.days === x}
                  onClick={() => setDraft({ ...draft, days: x })}
                  key={x}
                >
                  {x}
                  <small>days</small>
                </button>
              ))}
            </div>
            <Choice
              title="Typical session length"
              options={[...SESSION_LENGTHS]}
              value={draft.sessionLength || "25–35 min"}
              set={(sessionLength) => setDraft({ ...draft, sessionLength })}
            />
          </>
        )}
        {step >= 6 && step <= 14 && (
          <div className="onboarding-foods">
            {step === 6 && (
              <EatingPatternPicker
                value={mealDraft.dietPattern}
                set={setBuilderDietPattern}
              />
            )}
            {mealDraft.dietPattern && (
              <>
                <p className="helper">
                  Choose what you like, dislike, or feel neutral about. You can
                  leave every option blank.
                </p>
                <h3>
                  <span aria-hidden="true">{foodGroups[step - 6].icon}</span>{" "}
                  {foodGroups[step - 6].name}
                </h3>
                <div className="food-grid">
                  {foodGroups[step - 6].foods
                    .filter((food) =>
                      foodAllowed(
                        mealDraft.dietPattern,
                        foodGroups[step - 6].name,
                        food,
                      ),
                    )
                    .map((food) => (
                      <button
                        key={food}
                        className={
                          mealDraft.likes.includes(food)
                            ? "liked"
                            : mealDraft.dislikes.includes(food)
                              ? "disliked"
                              : ""
                        }
                        onClick={() => toggleMealFood(food)}
                        aria-label={`${food}: ${mealDraft.likes.includes(food) ? "Like" : mealDraft.dislikes.includes(food) ? "Dislike" : "Neutral"}. Activate to change preference`}
                      >
                        {food}
                        <small>
                          {mealDraft.likes.includes(food)
                            ? "Like"
                            : mealDraft.dislikes.includes(food)
                              ? "Dislike"
                              : "Neutral"}
                        </small>
                      </button>
                    ))}
                </div>
              </>
            )}
          </div>
        )}
        {step === 15 && (
          <div className="onboarding-foods">
            <label className="field-label" htmlFor="onboarding-extra-likes">Anything else you love?</label>
            <textarea
              id="onboarding-extra-likes"
              rows={2}
              value={mealDraft.extrasLiked}
              onChange={(e) => updateMeal({ extrasLiked: e.target.value })}
              placeholder="Add foods we did not list"
            />
            <label className="field-label" htmlFor="onboarding-extra-avoids">Anything else you avoid?</label>
            <textarea
              id="onboarding-extra-avoids"
              rows={2}
              value={mealDraft.extrasDisliked}
              onChange={(e) => updateMeal({ extrasDisliked: e.target.value })}
              placeholder="Add dislikes we did not list"
            />
          </div>
        )}
        {step === 16 && (
          <div>
            <section className="kitchen-photo-review onboarding-kitchen-photos">
              <div>
                <b>Photograph your fridge, freezer, and pantry</b>
                <small>
                  Flow can securely inspect each photo for clear, background,
                  and partially visible items. You confirm every detection
                  before it becomes pantry inventory. For crowded shelves,
                  add one full view plus overlapping close-ups with labels
                  facing the camera.
                </small>
              </div>
              <label className="kitchen-photo-upload">
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  capture="environment"
                  onChange={(e) => {
                    const files = Array.from(e.target.files || []);
                    setOnboardingKitchenPhotos((old) => [
                      ...old,
                      ...files.map((file) => ({
                        url: createMediaUrl(file),
                        name: file.name,
                        file,
                      })),
                    ]);
                    setOnboardingKitchenAnalysis(null);
                  }}
                />
                <span>＋ Take or upload kitchen photos</span>
                <small>Analysis sends photos to OpenRouter and its model provider. Their retention policies apply; avoid sensitive information. Inventory is saved only after your confirmation.</small>
              </label>
              {onboardingKitchenPhotos.length > 0 && (
                <>
                  <div className="kitchen-photo-grid">
                    {onboardingKitchenPhotos.map((photo, index) => (
                      <figure key={photo.url}>
                        <img
                          src={photo.url}
                          alt={`Fridge, freezer, or pantry reference ${index + 1}`}
                        />
                        <button
                          aria-label={`Remove ${photo.name}`}
                          onClick={() => {
                            setOnboardingKitchenPhotos((items) =>
                              items.filter((_, i) => i !== index),
                            );
                            setOnboardingKitchenAnalysis(null);
                          }}
                        >
                          ×
                        </button>
                      </figure>
                    ))}
                  </div>
                  <button
                    className="analyze-kitchen-button"
                    disabled={onboardingKitchenAnalyzing}
                    onClick={async () => {
                      const isCurrent=captureMediaRequest();
                      setOnboardingKitchenAnalyzing(true);
                      setOnboardingKitchenMessage("");
                      try {
                        const result=await analyzeKitchenFiles(
                            onboardingKitchenPhotos.map((photo) => photo.file),
                            data.profileId || '',
                          );
                        if(isCurrent())setOnboardingKitchenAnalysis(result);
                      } catch (error) {
                        if(!isCurrent())return;
                        setOnboardingKitchenMessage(
                          error instanceof Error
                            ? error.message
                            : "Analysis failed.",
                        );
                      } finally {
                        if(isCurrent())setOnboardingKitchenAnalyzing(false);
                      }
                    }}
                  >
                    {onboardingKitchenAnalyzing
                      ? "Inspecting every shelf, edge, and partial item…"
                      : "✦ Thoroughly analyze every photo"}
                  </button>
                  {onboardingKitchenMessage && (
                    <p className="photo-analysis-message">
                      {onboardingKitchenMessage}
                    </p>
                  )}
                  {onboardingKitchenAnalysis && (
                    <div className="kitchen-detection-review">
                      <div>
                        <b>Confirm each detected item</b>
                        <small>
                          Flow labels seasonings separately. Nothing enters
                          either inventory until you tap it.
                        </small>
                      </div>
                      <div>
                        {onboardingKitchenAnalysis.items.map((item, index) => {
                          const label = [item.brand, item.name]
                              .filter(Boolean)
                              .join(" "),
                            field = isSeasoningIngredient(label)
                              ? "seasonings"
                              : "pantry",
                            currentValue = mealDraft[field] || "",
                            selected = currentValue
                              .toLowerCase()
                              .includes(label.toLowerCase());
                          return (
                            <button
                              type="button"
                              key={`${label}-${index}`}
                              className={selected ? "selected" : ""}
                              aria-pressed={selected}
                              onClick={() => {
                                const current = currentValue
                                  .split(/,|\n/)
                                  .map((value) => value.trim())
                                  .filter(Boolean);
                                updateMeal({
                                  [field]: selected
                                    ? current
                                        .filter(
                                          (value) =>
                                            value.toLowerCase() !==
                                            label.toLowerCase(),
                                        )
                                        .join(", ")
                                    : [...current, label].join(", "),
                                });
                              }}
                            >
                              <span>{selected ? "✓" : "+"}</span>
                              <b>{label}</b>
                              <small>
                                {isSeasoningIngredient(label)
                                  ? "Seasoning · "
                                  : "Food · "}
                                {item.confidence} confidence
                                {item.partial ? " · partially visible" : ""}
                                {item.quantity ? ` · ${item.quantity}` : ""}
                                {item.visibleText
                                  ? ` · visible label: “${item.visibleText}”`
                                  : ""}
                                {item.evidence ? ` · ${item.evidence}` : ""}
                              </small>
                            </button>
                          );
                        })}
                      </div>
                      {onboardingKitchenAnalysis.notes.map((note) => (
                        <p key={note}>Photo tip: {note}</p>
                      ))}
                    </div>
                  )}
                </>
              )}
            </section>
            <label className="field-label">Ingredients you already have</label>
            <label>
              <b>Foods and main ingredients</b>
              <textarea
                rows={5}
                value={mealDraft.pantry || ""}
                onChange={(e) => updateMeal({ pantry: e.target.value })}
                placeholder="Frozen ground turkey, rice, eggs, canned beans, broccoli…"
              />
            </label>
            <label>
              <b>Seasonings, herbs and sauces</b>
              <textarea
                rows={4}
                value={mealDraft.seasonings || ""}
                onChange={(e) => updateMeal({ seasonings: e.target.value })}
                placeholder="Garlic powder, paprika, thyme, hot sauce, soy sauce…"
              />
            </label>
            <p className="helper">
              Your meal plan will use these first. Flow can build a separate
              grocery list for anything missing.
            </p>
            <label className="field-label" htmlFor="onboarding-meal-ideas">Your own meal or recipe ideas</label>
            <textarea
              id="onboarding-meal-ideas"
              rows={4}
              value={mealDraft.mealIdeas || ""}
              onChange={(e) => updateMeal({ mealIdeas: e.target.value })}
              placeholder="Type family recipes, favorite meals, or combinations you want made healthier"
            />
            <section className="appliance-setup onboarding-appliances">
              <div>
                <span>COOKING EQUIPMENT</span>
                <h3>What appliances and tools do you have?</h3>
                <p>
                  Choose everything available so your recipes use methods you
                  can actually follow.
                </p>
              </div>
              <div className="appliance-grid">
                {kitchenApplianceOptions.map((appliance) => (
                  <button
                    type="button"
                    key={appliance}
                    aria-pressed={(mealDraft.appliances || []).includes(appliance)}
                    className={
                      (mealDraft.appliances || []).includes(appliance)
                        ? "selected"
                        : ""
                    }
                    onClick={() =>
                      updateMeal({
                        appliances: (mealDraft.appliances || []).includes(
                          appliance,
                        )
                          ? (mealDraft.appliances || []).filter(
                              (item) => item !== appliance,
                            )
                          : [...(mealDraft.appliances || []), appliance],
                      })
                    }
                  >
                    {(mealDraft.appliances || []).includes(appliance)
                      ? "✓"
                      : "+"}
                    <span>{appliance}</span>
                  </button>
                ))}
              </div>
            </section>
          </div>
        )}
        {step === 17 && (
          <div>
            <div className="rule-picker">
              <b>Religious or ethical food rules</b>
              <div>
                {religiousRuleOptions.map((rule) => (
                  <button
                    type="button"
                    aria-pressed={(mealDraft.religiousRules || []).includes(
                      rule,
                    )}
                    className={
                      (mealDraft.religiousRules || []).includes(rule)
                        ? "selected"
                        : ""
                    }
                    key={rule}
                    onClick={() =>
                      updateMeal({
                        religiousRules: (
                          mealDraft.religiousRules || []
                        ).includes(rule)
                          ? (mealDraft.religiousRules || []).filter(
                              (item) => item !== rule,
                            )
                          : [...(mealDraft.religiousRules || []), rule],
                      })
                    }
                  >
                    {rule}
                  </button>
                ))}
              </div>
            </div>
            <div className="rule-picker">
              <b>Medical or ingredient restrictions</b>
              <small>
                These are filters, not prescriptions. Follow your clinician’s
                instructions.
              </small>
              <div>
                {medicalRestrictionOptions.map((rule) => (
                  <button
                    type="button"
                    aria-pressed={(
                      mealDraft.medicalRestrictions || []
                    ).includes(rule)}
                    className={
                      (mealDraft.medicalRestrictions || []).includes(rule)
                        ? "selected"
                        : ""
                    }
                    key={rule}
                    onClick={() =>
                      updateMeal({
                        medicalRestrictions: (
                          mealDraft.medicalRestrictions || []
                        ).includes(rule)
                          ? (mealDraft.medicalRestrictions || []).filter(
                              (item) => item !== rule,
                            )
                          : [...(mealDraft.medicalRestrictions || []), rule],
                      })
                    }
                  >
                    {rule}
                  </button>
                ))}
              </div>
            </div>
            <label className="field-label" htmlFor="onboarding-custom-food-rule">
              Other cultural, ethical, or clinician-provided rule
            </label>
            <textarea
              id="onboarding-custom-food-rule"
              rows={3}
              value={mealDraft.customDietRule || ""}
              onChange={(e) => updateMeal({ customDietRule: e.target.value })}
              placeholder="Describe the exact rule and permitted exceptions"
            />
            <label className="field-label" htmlFor="onboarding-food-allergies">
              Food allergies or ingredients that are unsafe for you
            </label>
            <textarea
              id="onboarding-food-allergies"
              rows={3}
              value={mealDraft.allergies}
              onChange={(e) => updateMeal({ allergies: e.target.value })}
              placeholder="For example: peanuts, shellfish, dairy"
            />
            <label className="field-label" htmlFor="onboarding-health-guidance">
              Health issues or professional nutrition guidance to consider
            </label>
            <textarea
              id="onboarding-health-guidance"
              rows={4}
              value={mealDraft.health}
              onChange={(e) => updateMeal({ health: e.target.value })}
              placeholder="Share only what you are comfortable sharing"
            />
            {(mealDraft.medicalRestrictions || []).some((rule) =>
              [
                "Renal restrictions",
                "Diabetes-aware",
                "Low-sodium",
                "Texture-modified diets",
              ].includes(rule),
            ) && (
              <label>
                Clinician-provided nutrition instructions
                <textarea
                  rows={3}
                  value={mealDraft.clinicianNutritionGuidance || ""}
                  onChange={(e) =>
                    updateMeal({ clinicianNutritionGuidance: e.target.value })
                  }
                  placeholder="Enter only the food, fluid, texture, sodium, potassium, carbohydrate, or other targets your clinician gave you"
                />
              </label>
            )}
            {!medicalNutritionSafety.valid && (
              <div className="notice" role="alert">
                <span>
                  <b>Clinician guidance needed</b>
                  <small>{medicalNutritionSafety.message}</small>
                </span>
              </div>
            )}
            <div className="notice">
              <span>
                <b>Safety first</b>
                <small>
                  Flow can adapt general meal ideas but does not diagnose or
                  replace care from your clinician or registered dietitian.
                </small>
              </span>
            </div>
          </div>
        )}
        {step === 18 && (
          <div>
            <Choice
              title="Meal style"
              options={[
                "Balanced & flexible",
                "High protein",
                "Plant-forward",
                "Lower cost",
                "Quick & easy",
              ]}
              value={mealDraft.style}
              set={(style) => updateMeal({ style })}
            />
            <label className="field-label">Meals per day</label>
            <div className="day-picker">
              {[2, 3, 4, 5].map((count) => (
                <button
                  key={count}
                  className={mealDraft.mealsPerDay === count ? "selected" : ""}
                  aria-pressed={mealDraft.mealsPerDay === count}
                  onClick={() => updateMeal({ mealsPerDay: count })}
                >
                  {count}
                  <small>meals</small>
                </button>
              ))}
            </div>
            <Choice
              title="Meal repetition"
              options={[
                "Variety first",
                "Some leftovers",
                "Meal prep and repeat",
              ]}
              value={mealDraft.repeatPreference || "Variety first"}
              set={(repeatPreference) =>
                updateMeal({
                  repeatPreference:
                    repeatPreference as MealPrefs["repeatPreference"],
                })
              }
            />
            <label className="field-label">
              Maximum times the same meal may repeat per week
              <input
                type="number"
                min="1"
                max="14"
                value={mealDraft.maxRepeatsPerWeek || 2}
                onChange={(e) =>
                  updateMeal({
                    maxRepeatsPerWeek: Math.max(
                      1,
                      Math.min(14, +e.target.value || 1),
                    ),
                  })
                }
              />
            </label>
            <Choice
              title="Breakfast preference"
              options={["Breakfast foods", "Any food"]}
              value={mealDraft.breakfastPreference || "Breakfast foods"}
              set={(breakfastPreference) =>
                updateMeal({
                  breakfastPreference:
                    breakfastPreference as MealPrefs["breakfastPreference"],
                })
              }
            />
            <label className="money-toggle">
              <input
                type="checkbox"
                checked={!!mealDraft.moneySaver}
                onChange={(e) => updateMeal({ moneySaver: e.target.checked })}
              />
              <span>
                <b>Money-saver mode</b>
                <small>
                  Prioritize pantry ingredients, leftovers, frozen proteins,
                  store brands, and budget-friendly swaps.
                </small>
              </span>
            </label>
            <label className="sweet-treat-choice">
              <input
                type="checkbox"
                checked={!!mealDraft.sweetTreat}
                onChange={(e) => updateMeal({ sweetTreat: e.target.checked })}
              />
              <span>
                <b>Add a sweet treat to my meal plan</b>
                <small>
                  Include one safe, preference-matched treat when a compatible
                  recipe exists.
                </small>
              </span>
            </label>
          </div>
        )}
        {step === 19 && (
          <div className="onboarding-macro-goals">
            <Choice
              title="Body goal"
              options={["Lose weight gradually", "Maintain", "Build muscle"]}
              value={
                mealDraft.macroGoal === "lose"
                  ? "Lose weight gradually"
                  : mealDraft.macroGoal === "maintain"
                    ? "Maintain"
                    : mealDraft.macroGoal === "gain"
                      ? "Build muscle"
                      : ""
              }
              set={(value) =>
                updateMeal({
                  macroGoal:
                    value === "Lose weight gradually"
                      ? "lose"
                      : value === "Build muscle"
                        ? "gain"
                        : "maintain",
                })
              }
            />
            <Choice
              title="Meal and macro approach"
              options={[
                "Let Flow guide me",
                "Higher protein",
                "Lower carbohydrate",
                "Keto-style",
                "Enter my own macros",
              ]}
              value={
                mealDraft.macroApproach === "guided"
                  ? "Let Flow guide me"
                  : mealDraft.macroApproach === "high-protein"
                    ? "Higher protein"
                    : mealDraft.macroApproach === "lower-carb"
                      ? "Lower carbohydrate"
                      : mealDraft.macroApproach === "keto"
                        ? "Keto-style"
                        : mealDraft.macroApproach === "custom"
                          ? "Enter my own macros"
                          : ""
              }
              set={(value) =>
                updateMeal({
                  macroApproach:
                    value === "Higher protein"
                      ? "high-protein"
                      : value === "Lower carbohydrate"
                        ? "lower-carb"
                        : value === "Keto-style"
                          ? "keto"
                          : value === "Enter my own macros"
                            ? "custom"
                            : "guided",
                })
              }
            />
            <div className="meal-controls macro-goal-controls">
              <label>
                Current weight
                <div className="weight-input">
                  <input
                    aria-label="Current weight"
                    {...numericErrorAttributes(currentWeightError,'onboarding-current-weight-error')}
                    type="number"
                    min={mealDraft.weightUnit === "kg" ? 30 : 66}
                    max={mealDraft.weightUnit === "kg" ? 360 : 794}
                    value={mealDraft.weight ?? ""}
                    onChange={(e) =>
                      updateMeal({ weight: optionalNumber(e.target.value) })
                    }
                  />
                  <select
                    aria-label="Weight unit"
                    value={mealDraft.weightUnit || ""}
                    onChange={(e) =>
                      updateMeal({
                        weightUnit: (e.target.value || undefined) as
                          "lb" | "kg" | undefined,
                      })
                    }
                  >
                    <option value="" disabled>
                      Unit
                    </option>
                    <option>lb</option>
                    <option>kg</option>
                  </select>
                </div>
                {currentWeightError && <small id="onboarding-current-weight-error" role="status">{currentWeightError}</small>}
              </label>
              <label>
                Goal weight
                <input
                  {...numericErrorAttributes(goalWeightError,'onboarding-goal-weight-error')}
                  type="number"
                  min={mealDraft.weightUnit === "kg" ? 30 : 66}
                  max={mealDraft.weightUnit === "kg" ? 360 : 794}
                  value={mealDraft.goalWeight ?? ""}
                  onChange={(e) =>
                    updateMeal({ goalWeight: optionalNumber(e.target.value) })
                  }
                />
                {goalWeightError && <small id="onboarding-goal-weight-error" role="status">{goalWeightError}</small>}
              </label>
              <label>
                Goal date
                <input
                  type="date"
                  min={new Date().toISOString().slice(0, 10)}
                  value={mealDraft.targetDate || ""}
                  onChange={(e) =>
                    updateMeal({ targetDate: e.target.value || undefined })
                  }
                />
              </label>
            </div>
            {mealDraft.macroApproach === "custom" && (
              <div className="custom-macros">
                <label>
                  Protein (g)
                  <input
                    {...numericErrorAttributes(proteinFieldError,'onboarding-protein-error')}
                    type="number"
                    min="20"
                    max="400"
                    value={mealDraft.customProtein ?? ""}
                    onChange={(e) =>
                      updateMeal({
                        customProtein: optionalNumber(e.target.value),
                      })
                    }
                  />
                  {proteinFieldError && <small id="onboarding-protein-error" role="status">{proteinFieldError}</small>}
                </label>
                <label>
                  Carbs (g)
                  <input
                    {...numericErrorAttributes(carbsFieldError,'onboarding-carbs-error')}
                    type="number"
                    min="0"
                    max="800"
                    value={mealDraft.customCarbs ?? ""}
                    onChange={(e) =>
                      updateMeal({
                        customCarbs: optionalNumber(e.target.value),
                      })
                    }
                  />
                  {carbsFieldError && <small id="onboarding-carbs-error" role="status">{carbsFieldError}</small>}
                </label>
                <label>
                  Fat (g)
                  <input
                    {...numericErrorAttributes(fatFieldError,'onboarding-fat-error')}
                    type="number"
                    min="20"
                    max="300"
                    value={mealDraft.customFat ?? ""}
                    onChange={(e) =>
                      updateMeal({ customFat: optionalNumber(e.target.value) })
                    }
                  />
                  {fatFieldError && <small id="onboarding-fat-error" role="status">{fatFieldError}</small>}
                </label>
              </div>
            )}
            {builderTargetDays > 0 && (
              <div className="goal-date-summary">
                <span>YOUR GOAL TIMELINE</span>
                <b>
                  {builderTargetDays} days · {builderTargetWeeks} weeks
                </b>
                <p>
                  {builderWeightChange
                    ? `${builderWeightChange.toFixed(1)} ${mealDraft.weightUnit || "lb"} total · about ${builderWeeklyChange.toFixed(2)} ${mealDraft.weightUnit || "lb"} per week implied.`
                    : "Add current and goal weight to see the pace."}
                </p>
              </div>
            )}
            {!planSafety.valid && (
              <div className="notice" role="alert">
                <span>
                  <b>Revise this before Flow builds your plan</b>
                  <small>{planSafety.message}</small>
                </span>
              </div>
            )}
          </div>
        )}
        {step === 20 && (
          <div className="meet-flow">
            <span className="big-check">✓</span>
            <h2>Your movement and meal Flow is ready</h2>
            <p>
              Your {generatedPlan.length}-day exercise plan and{" "}
              {mealDraft.mealsPerDay}-meal daily rhythm use the goals, foods,
              kitchen ingredients, and needs you shared.
            </p>
            <section className="unlock-preview">
              <div>
                <span>NUTRITION PREVIEW</span>
                <b>
                  {mealDraft.dietPattern} · {mealDraft.mealsPerDay} meals per
                  day
                </b>
                <small>
                  {[
                    ...(mealDraft.religiousRules || []),
                    ...(mealDraft.medicalRestrictions || []),
                  ].join(" · ") || "No additional dietary rules selected"}
                </small>
                <p>
                  Example direction:{" "}
                  {mealDraft.likes.slice(0, 3).join(" + ") ||
                    "meals ranked from your approved foods"}
                  . Exact recipes and quantities are checked against
                  restrictions before entering the plan.
                </p>
              </div>
              <div>
                <span>FITNESS PREVIEW</span>
                <b>{draft.goal}</b>
                <small>
                  {draft.environments.join(" + ")} · {draft.experience} ·{" "}
                  {mealDraft.mobilityLevel}
                </small>
              </div>
              <div>
                <span>MEMBERSHIP</span>
                <b>Flow+ · $11.11 per month</b>
                <small>
                  Unlocks the complete meal plan, recipes, grocery tools,
                  workouts, and progress tracking. You confirm payment before
                  Stripe charges you.
                </small>
              </div>
            </section>
            {generatedPlan.map((w, i) => (
              <div key={w.title}>
                <span>{["MON", "WED", "FRI", "SAT", "SUN"][i]}</span>
                <b>{w.title}</b>
                <small>{w.duration} min</small>
              </div>
            ))}
          </div>
        )}
        <div className="form-actions">
          <button
            disabled={step === 1}
            className="secondary"
            onClick={() => {
              const updated = { ...draft, onboardingStep: step - 1 };
              setDraft(updated);
              setStep(step - 1);
              void persistOnboarding(updated);
            }}
          >
            ← Back
          </button>
          <button className="primary" disabled={!canContinue} onClick={next}>
            {step === 20 ? "Continue to unlock" : "Continue"} →
          </button>
        </div>
      </div>
    </div>
  );
}
function Choice({
  title,
  options,
  value,
  set,
}: {
  title: string;
  options: string[];
  value: string;
  set: (x: string) => void;
}) {
  return (
    <div className="choice" role="group" aria-label={title}>
      <label className="field-label">{title}</label>
      {options.map((x) => (
        <button
          key={x}
          className={value === x ? "selected" : ""}
          type="button"
          aria-pressed={value === x}
          onClick={() => set(x)}
        >
          <i />
          {x}
        </button>
      ))}
    </div>
  );
}

function SubscriptionGate({
  data,
  setData,
  go,
  authUser,
  onAuthenticated,
  onUnlocked,
  isCurrent,
}: {
  data: Saved;
  setData: Dispatch<SetStateAction<Saved>>;
  go: (screen: Screen) => void;
  authUser: User | null;
  onAuthenticated: (user: User, isNew: boolean) => void | Promise<void>;
  onUnlocked: () => void;
  isCurrent: () => boolean;
}) {
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [showAccount, setShowAccount] = useState(false);
  const billingMounted=useRef(true),billingPending=useRef(false);
  useEffect(()=>{billingMounted.current=true;return()=>{billingMounted.current=false;};},[]);
  const currentBilling=()=>billingMounted.current && isCurrent();
  const verify = async () => {
    if(billingPending.current || !currentBilling()) return;
    billingPending.current=true;
    setLoading(true);
    setMessage("Checking your membership…");
    try {
      const response = await premiumFetch("/api/billing/entitlement", {
        cache: "no-store",
        headers: {'x-flowhf-expected-user':authUser?.id || data.profileId || ''},
      });
      const result = entitlementProjection(await response.json(),response.ok);
      if(!currentBilling()) return;
      if (result.active) {
        setData((current)=>({
          ...current,
          subscriptionStatus: "active",
          subscriptionTier: "flowhf-monthly",
          subscriptionAccess: result.access || "paid",
          subscriptionCheckedAt: new Date().toISOString(),
          subscriptionCurrentPeriodEnd: result.currentPeriodEnd,
          subscriptionCancelAtPeriodEnd: result.cancelAtPeriodEnd,
          subscriptionCancelAt: result.cancelAt,
        }));
        onUnlocked();
        return;
      }
      setMessage(
        "We have not received an active subscription yet. If you just paid, wait a few seconds and check again.",
      );
    } catch {
      if(!currentBilling()) return;
      setMessage(
        "We could not verify the membership right now. Your questionnaire and generated plan remain saved.",
      );
    } finally {
      billingPending.current=false;
      if(currentBilling()) setLoading(false);
    }
  };
  useEffect(() => {
    void verify();
  }, []);
  const checkout = async (forceToken?: string) => {
    if(billingPending.current || !currentBilling()) return;
    billingPending.current=true;
    setLoading(true);
    setMessage("");
    try {
      const session=supabase?(await supabase.auth.getSession()).data.session:null;
      if(!currentBilling()) return;
      if (!session?.access_token || !authUser || session.user.id!==authUser.id || data.profileId!==authUser.id) {
        setShowAccount(true);
        setMessage(
          "Create an account or sign in first. Your completed questionnaire will be saved to that account before payment.",
        );
        setLoading(false);
        return;
      }
      // forceToken is not an ownership input; only the current owned session is used.
      const response = await premiumFetch("/api/billing/checkout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          'x-flowhf-expected-user':authUser.id,
        },
        body: JSON.stringify({ action: 'flow_plus_monthly' }),
      });
      const result = (await response.json()) as {
        url?: string;
        error?: string;
        alreadyActive?: boolean;
        access?: "paid" | "qa";
        currentPeriodEnd?: string | null;
        cancelAtPeriodEnd?: boolean;
        cancelAt?: string | null;
        accountRequired?: boolean;
      };
      if(!currentBilling()) return;
      if (result.accountRequired) {
        setShowAccount(true);
        throw new Error(
          result.error || "Sign in before continuing to payment.",
        );
      }
      if (response.ok && result.alreadyActive && ['paid','qa'].includes(result.access || '')) {
        setData((current)=>({
          ...current,
          subscriptionStatus: "active",
          subscriptionTier: "flowhf-monthly",
          subscriptionAccess: result.access || "qa",
          subscriptionCheckedAt: new Date().toISOString(),
          subscriptionCurrentPeriodEnd: result.currentPeriodEnd,
          subscriptionCancelAtPeriodEnd: result.cancelAtPeriodEnd,
          subscriptionCancelAt: result.cancelAt,
        }));
        onUnlocked();
        return;
      }
      if (!response.ok || !result.url)
        throw new Error(result.error || "Checkout could not be started.");
      await trackProductEvent("checkout_started",{method:"stripe_checkout"});
      location.assign(result.url);
    } catch (error) {
      if(!currentBilling()) return;
      setMessage(
        error instanceof Error
          ? error.message
          : "Checkout could not be started.",
      );
    } finally {
      billingPending.current=false;
      if(currentBilling()) setLoading(false);
    }
  };
  return (
    <div className="page subscription-page">
      <Header
        eyebrow="YOUR FLOW IS READY"
        title="Unlock your personalized results"
        sub="You finished every question. Your plan is generated and waiting—nothing you entered will be lost."
      />
      <section className="subscription-card">
        <div className="subscription-ready">
          <span>✓</span>
          <div>
            <b>{data.plan.length}-day movement plan generated</b>
            <small>
              Plus your personalized meal rhythm, grocery preferences, and
              progress tools.
            </small>
          </div>
        </div>
        <div className="flow-tier-label">FLOW+</div>
        <div className="subscription-price">
          <span>$</span>
          <b>11.11</b>
          <em>/ month</em>
        </div>
        <p className="subscription-trial"><b>7 days included</b> · Then $11.11/month unless canceled before the trial ends.</p>
        <ul>
          <li>Full personalized meal planning, recipes, and grocery tools</li>
          <li>Full workout programming and exercise guidance</li>
          <li>Advanced personalization and ongoing plan adaptation</li>
          <li>Cancel through secure Stripe billing</li>
        </ul>
        <button
          className="primary subscribe-button"
          disabled={loading}
          onClick={() => void checkout()}
        >
          {loading ? "Please wait…" : "Start my 7-day trial securely"}
        </button>
        <button
          className="continue-free"
          disabled={loading}
          onClick={() => go("home")}
        >
          Continue with Free Flow
        </button>
        <button className="secondary" disabled={loading} onClick={verify}>
          Already subscribed? Check access
        </button>
        {!authUser && showAccount && (
          <section className="checkout-account">
            <div>
              <span>STEP 1 OF 2</span>
              <h3>Save your Flow before payment</h3>
              <p>
                Your verified account securely connects this questionnaire,
                Stripe subscription, invoices, and access.
              </p>
            </div>
            <AuthPanel
              initialMode="signup"
              onAuthenticated={async (user, isNew) => {
                await onAuthenticated(user, isNew);
                const token = supabase
                  ? (await supabase.auth.getSession()).data.session
                      ?.access_token
                  : null;
                if (token) await checkout(token);
              }}
            />
          </section>
        )}
        {authUser && (
          <p className="checkout-owner-line">
            ✓ Subscription will belong to <b>{authUser.email}</b>
          </p>
        )}
        {message && (
          <p className="subscription-message" role="status">
            {message}
          </p>
        )}
        <p className="subscription-privacy">
          <b>Your choice stays flexible.</b> Free Flow remains available, and
          you can upgrade later. FlowHF never uses one person’s questionnaire,
          goals, food choices, health selections, grocery data, or plans to
          generate another person’s results.
        </p>
        <button className="edit-before-pay" onClick={() => go("builder")}>
          ← Edit my answers before subscribing
        </button>
      </section>
    </div>
  );
}

const workoutLibrary = [
  ["Bodyweight squat", "Lower body", "Bodyweight"],
  ["Reverse lunge", "Lower body", "Bodyweight"],
  ["Forward lunge", "Lower body", "Bodyweight"],
  ["Lateral lunge", "Lower body", "Bodyweight"],
  ["Glute bridge", "Glutes", "Floor / mat"],
  ["Single-leg glute bridge", "Glutes", "Floor / mat"],
  ["Clamshell", "Hips", "Floor / mat"],
  ["Donkey kick", "Glutes", "Floor / mat"],
  ["Fire hydrant", "Hips", "Floor / mat"],
  ["Calf raise", "Lower body", "Bodyweight"],
  ["Wall push-up", "Chest", "Wall"],
  ["Knee push-up", "Chest", "Floor / mat"],
  ["Push-up", "Chest", "Bodyweight"],
  ["Plank", "Core", "Floor / mat"],
  ["Side plank", "Core", "Floor / mat"],
  ["Dead bug", "Core", "Floor / mat"],
  ["Bird dog", "Core", "Floor / mat"],
  ["Mountain climber", "Full body", "Bodyweight"],
  ["Standing abdominal brace", "Core", "None"],
  ["Controlled stomach vacuum", "Core", "None"],
  ["Dumbbell goblet squat", "Lower body", "Dumbbells"],
  ["Dumbbell Romanian deadlift", "Hamstrings", "Dumbbells"],
  ["Dumbbell chest press", "Chest", "Dumbbells"],
  ["One-arm dumbbell row", "Back", "Dumbbells"],
  ["Dumbbell shoulder press", "Shoulders", "Dumbbells"],
  ["Dumbbell lateral raise", "Shoulders", "Dumbbells"],
  ["Dumbbell biceps curl", "Arms", "Dumbbells"],
  ["Dumbbell triceps extension", "Arms", "Dumbbells"],
  ["Dumbbell step-up", "Lower body", "Dumbbells + step"],
  ["Dumbbell farmer carry", "Full body", "Dumbbells"],
  ["Kettlebell deadlift", "Lower body", "Kettlebell"],
  ["Kettlebell goblet squat", "Lower body", "Kettlebell"],
  ["Kettlebell swing", "Full body", "Kettlebell"],
  ["Resistance-band lateral walk", "Hips", "Resistance band"],
  ["Band glute kick-back", "Glutes", "Resistance band"],
  ["Band pull-apart", "Back", "Resistance band"],
  ["Band chest press", "Chest", "Resistance band"],
  ["Band face pull", "Back", "Resistance band"],
  ["Band pallof press", "Core", "Resistance band"],
  ["Assisted pull-up", "Back", "Pull-up bar / band"],
  ["Barbell back squat", "Lower body", "Barbell + rack"],
  ["Barbell deadlift", "Full body", "Barbell"],
  ["Barbell bench press", "Chest", "Barbell + bench"],
  ["Barbell hip thrust", "Glutes", "Barbell + bench"],
  ["Cable row", "Back", "Cable machine"],
  ["Cable chest fly", "Chest", "Cable machine"],
  ["Cable kick-back", "Glutes", "Cable machine"],
  ["Lat pull-down", "Back", "Lat pull-down machine"],
  ["Leg press", "Lower body", "Leg press machine"],
  ["Leg extension", "Quadriceps", "Leg extension machine"],
  ["Hamstring curl", "Hamstrings", "Leg curl machine"],
  ["Chest press machine", "Chest", "Chest press machine"],
  ["Smith-machine squat", "Lower body", "Smith machine"],
  ["Chair sit-to-stand", "Lower body", "Chair"],
  ["Seated knee extension", "Lower body", "Chair"],
  ["Seated band row", "Back", "Chair + band"],
  ["Chair-supported balance", "Balance", "Chair"],
  ["Bed heel slide", "Mobility", "Bed"],
  ["Bed glute bridge", "Glutes", "Bed"],
  ["Side-lying bed leg lift", "Hips", "Bed"],
  ["Pool forward walk", "Full body", "Pool"],
  ["Water row", "Back", "Pool"],
  ["Pool-wall flutter kick", "Lower body", "Pool wall"],
  ["Standing water hip abduction", "Hips", "Pool"],
  ["Beginner pole-supported squat", "Lower body", "Pole"],
  ["Treadmill walk", "Cardio", "Treadmill"],
  ["Treadmill run", "Cardio", "Treadmill"],
  ["Stationary bike", "Cardio", "Exercise bike"],
  ["Elliptical", "Cardio", "Elliptical"],
  ["Rowing machine", "Full body", "Rowing machine"],
  ["Stair climber", "Cardio", "Stair climber"],
  ["Jump rope", "Cardio", "Jump rope"],
  ["Battle ropes", "Full body", "Battle ropes"],
  ["Box step-up", "Lower body", "Plyometric box"],
  ["Medicine-ball slam", "Full body", "Medicine ball"],
  ["Stability-ball crunch", "Core", "Stability ball"],
  ["BOSU balance hold", "Balance", "BOSU"],
  ["Foam-roller thoracic mobility", "Mobility", "Foam roller"],
  ["Yoga cat-cow", "Mobility", "Yoga mat"],
  ["Pilates hundred", "Core", "Pilates mat"],
  ["Dance side step", "Cardio", "None"],
] as const;

function CustomWorkoutBuilder({
  data,
  setData,
  go,
  editingWorkoutId,
}: {
  data: Saved;
  setData: (data: Saved) => void;
  go: (screen: Screen) => void;
  editingWorkoutId?: string | null;
}) {
  const editingWorkout = editingWorkoutId ? data.plan.find((workout, index) => workoutRecordKey(workout, index) === editingWorkoutId) : undefined;
  const [search, setSearch] = useState(""),
    [area, setArea] = useState("All areas"),
    [equipment, setEquipment] = useState("All equipment"),
    [title, setTitle] = useState(editingWorkout?.title || "My Custom Flow"),
    [selected, setSelected] = useState<Exercise[]>(editingWorkout?.exercises.map((exercise) => ({ ...exercise })) || []),
    [customName, setCustomName] = useState(""),
    [saveMessage, setSaveMessage] = useState("");
  const areas = [
      "All areas",
      ...new Set(workoutLibrary.map((item) => item[1])),
    ],
    equipmentOptions = [
      "All equipment",
      ...new Set(workoutLibrary.map((item) => item[2])),
    ];
  const matches = workoutLibrary.filter(
    (item) =>
      (area === "All areas" || item[1] === area) &&
      (equipment === "All equipment" || item[2] === equipment) &&
      `${item[0]} ${item[1]} ${item[2]}`
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  const add = (name: string, target?: string, gear?: string) => {
    const exercise = exerciseFromName(name);
    setSelected((items) => [
      ...items,
      {
        ...exercise,
        target: target || exercise.target,
        equipment: gear || exercise.equipment,
      },
    ]);
  };
  const update = (index: number, changes: Partial<Exercise>) =>
    setSelected((items) =>
      items.map((item, i) => (i === index ? { ...item, ...changes } : item)),
    );
  const move = (index: number, direction: -1 | 1) =>
    setSelected((items) => {
      const next = [...items],
        target = index + direction;
      if (target < 0 || target >= next.length) return items;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  const titleValid = title.trim().length > 0 && title.trim().length <= 80;
  const exerciseValid = (exercise: Exercise) =>
    Number.isInteger(exercise.sets) &&
    exercise.sets >= 1 &&
    exercise.sets <= 20 &&
    Number.isInteger(exercise.rest) &&
    exercise.rest >= 0 &&
    exercise.rest <= 900 &&
    ((exercise.reps !== undefined &&
      Number.isInteger(exercise.reps) &&
      exercise.reps >= 1 &&
      exercise.reps <= 1000) ||
      (exercise.seconds !== undefined &&
        Number.isInteger(exercise.seconds) &&
        exercise.seconds >= 1 &&
        exercise.seconds <= 3600));
  const workoutValid =
    titleValid && selected.length > 0 && selected.every(exerciseValid);
  const save = (start: boolean) => {
    if (editingWorkoutId && !editingWorkout) {
      setSaveMessage("This workout is no longer in your plan. Reopen your plan before saving.");
      return;
    }
    if (editingWorkoutId && (data.partialWorkout?.workoutId === editingWorkoutId || data.partialWorkout?.workoutTitle === editingWorkout?.title)) {
      setSaveMessage("Resume or end this workout’s saved draft before changing its exercises. Your draft has not been deleted.");
      return;
    }
    if (!workoutValid) {
      setSaveMessage(
        "Fix the highlighted workout title, sets, repetitions or time, and rest values before saving.",
      );
      return;
    }
    const duration = Math.max(
      1,
      Math.round(
        selected.reduce(
          (total, item) =>
            total +
            (item.seconds || (item.reps || 10) * 4) * item.sets +
            item.rest * Math.max(0, item.sets - 1),
          0,
        ) / 60,
      ),
    );
    const id = editingWorkoutId || newPrivateId("workout"),
      workout: Workout = {
        id,
        title: title.trim(),
        focus: [
          ...new Set(selected.map((item) => item.target.split("·")[0].trim())),
        ]
          .slice(0, 3)
          .join(" · "),
        duration,
        exercises: selected,
      };
    setData({
      ...data,
      activeWorkoutId: start ? id : data.activeWorkoutId,
      plan: editingWorkoutId ? replaceWorkoutRecord(data.plan, editingWorkoutId, workout) : [...data.plan, workout],
    });
    setSaveMessage("Workout saved.");
    go(start ? "workout" : "plan");
  };
  return (
    <div className="page custom-workout-page">
      <Header
        eyebrow="BUILD YOUR OWN FLOW"
        title="Every move, your way"
        sub="Choose exercises from every environment and equipment style, then customize the complete workout."
      />
      <section className="custom-workout-tools">
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search squat, back, dumbbells, chair, pool…"
          aria-label="Search exercises"
        />
        <select
          value={area}
          onChange={(event) => setArea(event.target.value)}
          aria-label="Filter by body area"
        >
          {areas.map((option) => (
            <option key={option}>{option}</option>
          ))}
        </select>
        <select
          value={equipment}
          onChange={(event) => setEquipment(event.target.value)}
          aria-label="Filter by equipment"
        >
          {equipmentOptions.map((option) => (
            <option key={option}>{option}</option>
          ))}
        </select>
      </section>
      <section className="custom-exercise-layout">
        <div className="exercise-catalog">
          <div className="catalog-heading">
            <div>
              <span>EXERCISE LIBRARY</span>
              <h3>{matches.length} matching movements</h3>
            </div>
            <p>
              Each movement includes form guidance, target area, equipment,
              modification, and a visual demonstration.
            </p>
          </div>
          {matches.length ? (
            <div className="catalog-grid">
              {matches.map((item) => (
                <article key={`${item[0]}-${item[2]}`}>
                  <FormDiagram name={item[0]} />
                  <div>
                    <b>{item[0]}</b>
                    <small>
                      {item[1]} · {item[2]}
                    </small>
                    <p>{exerciseFromName(item[0]).cue}</p>
                    <button onClick={() => add(item[0], item[1], item[2])}>
                      ＋ Add exercise
                    </button>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="empty-filter-state">
              <b>No compatible exercises found</b>
              <p>Clear the filters or search a broader movement name.</p>
              <button
                onClick={() => {
                  setSearch("");
                  setArea("All areas");
                  setEquipment("All equipment");
                }}
              >
                Clear filters
              </button>
            </div>
          )}
          <div className="custom-movement">
            <input
              aria-label="Custom exercise name"
              maxLength={100}
              value={customName}
              onChange={(event) => setCustomName(event.target.value)}
              placeholder="Add an exercise not listed"
            />
            <button
              disabled={!customName.trim()}
              onClick={() => {
                add(customName.trim(), "Custom focus", "User-selected");
                setCustomName("");
              }}
            >
              Add my exercise
            </button>
          </div>
        </div>
        <aside className="workout-composer">
          <span>YOUR WORKOUT</span>
          <input
            className="workout-title-input"
            maxLength={80}
            aria-invalid={!titleValid}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            aria-label="Workout title"
          />
          {!titleValid && (
            <small className="field-error">
              Enter a title between 1 and 80 characters.
            </small>
          )}
          <p>
            {selected.length
              ? `${selected.length} exercise${selected.length === 1 ? "" : "s"} selected`
              : "Choose exercises to begin."}
          </p>
          {selected.map((exercise, index) => (
            <article
              key={`${exercise.name}-${index}`}
              className={exerciseValid(exercise) ? "" : "invalid"}
            >
              <div className="composer-head">
                <b>
                  {index + 1}. {exercise.name}
                </b>
                <div>
                  <button
                    aria-label={`Move ${exercise.name} up`}
                    onClick={() => move(index, -1)}
                    disabled={!index}
                  >
                    ↑
                  </button>
                  <button
                    aria-label={`Move ${exercise.name} down`}
                    onClick={() => move(index, 1)}
                    disabled={index === selected.length - 1}
                  >
                    ↓
                  </button>
                  <button
                    aria-label={`Remove ${exercise.name}`}
                    onClick={() =>
                      setSelected((items) =>
                        items.filter((_, i) => i !== index),
                      )
                    }
                  >
                    ×
                  </button>
                </div>
              </div>
              <div className="composer-fields">
                <label>
                  Sets
                  <input
                    type="number"
                    min="1"
                    max="20"
                    step="1"
                    value={exercise.sets}
                    onChange={(event) =>
                      update(index, { sets: Number(event.target.value) })
                    }
                  />
                </label>
                <label>
                  {exercise.seconds ? "Seconds" : "Reps"}
                  <input
                    type="number"
                    min="1"
                    max={exercise.seconds ? 3600 : 1000}
                    step="1"
                    value={exercise.seconds || exercise.reps || 0}
                    onChange={(event) =>
                      update(
                        index,
                        exercise.seconds
                          ? { seconds: Number(event.target.value) }
                          : { reps: Number(event.target.value) },
                      )
                    }
                  />
                </label>
                <label>
                  Rest (seconds)
                  <input
                    type="number"
                    min="0"
                    max="900"
                    step="1"
                    value={exercise.rest}
                    onChange={(event) =>
                      update(index, { rest: Number(event.target.value) })
                    }
                  />
                </label>
              </div>
              {!exerciseValid(exercise) && (
                <small className="field-error">
                  Sets and reps/time must be positive whole numbers; rest must
                  be 0–900 seconds.
                </small>
              )}
              <label className="side-instruction">
                Side / special instruction
                <input
                  maxLength={160}
                  value={exercise.side || "Both sides evenly"}
                  onChange={(event) =>
                    update(index, { side: event.target.value })
                  }
                />
              </label>
              <details>
                <summary>Form, purpose &amp; modification</summary>
                <p>
                  <b>Form:</b> {exercise.cue}
                </p>
                <p>
                  <b>Why:</b> {exercise.why}
                </p>
                <p>
                  <b>Easier:</b> {exercise.modification}
                </p>
              </details>
            </article>
          ))}
          {saveMessage && (
            <p role="status" className="save-message">
              {saveMessage}
            </p>
          )}
          <div className="composer-actions">
            <button
              className="secondary"
              disabled={!workoutValid}
              onClick={() => save(false)}
            >
              Save to my plan
            </button>
            <button
              className="primary"
              disabled={!workoutValid}
              onClick={() => save(true)}
            >
              Save &amp; start now
            </button>
          </div>
        </aside>
      </section>
    </div>
  );
}

function Plan({
  data,
  setData,
  go,
  editWorkout,
}: {
  data: Saved;
  setData: Dispatch<SetStateAction<Saved>>;
  go: (s: Screen) => void;
  editWorkout: (id: string) => void;
}) {
  const [open, setOpen] = useState(0);
  const [swapIndex, setSwapIndex] = useState<string | null>(null);
  const [swapMessage, setSwapMessage] = useState("");
  const [adaptPreview,setAdaptPreview]=useState<{workoutId:string;title:string;fingerprint:string;reason:string;changes:{index:number;name:string;before:number;after:number;unit:string;explanation:string}[];clientSignature:string}|null>(null);
  const [adaptBusy,setAdaptBusy]=useState(false),[adaptMessage,setAdaptMessage]=useState("");
  const adaptLock=useRef(false);
  let planLocks:{workouts:string[];exercises:Record<string,string[]>}={workouts:[],exercises:{}};
  let lockError='';
  try {planLocks=adaptationLocks(data);} catch {lockError='Saved lock preferences need review. They are preserved; no lock changes or adaptation will be applied.';}
  const adaptationSignature=(state:Saved,id:string)=>JSON.stringify({profileId:state.profileId,workout:selectedWorkoutRecord(state.plan,id),profile:adaptationProfile(state),locks:adaptationLocks(state)});
  const requestAdaptation=async (id:string,confirm=false)=>{
    if(adaptLock.current) return;
    try {
      const clientSignature=adaptationSignature(data,id);
      if(confirm && (!adaptPreview || adaptPreview.workoutId!==id || adaptPreview.clientSignature!==clientSignature)) throw new Error("Your workout or preferences changed. Request a fresh preview.");
      adaptLock.current=true;setAdaptBusy(true);setAdaptMessage("");
      const response=await premiumFetch('/api/workouts/adapt',{method:'POST',headers:{'content-type':'application/json','x-flowhf-expected-user':data.profileId || ''},body:JSON.stringify({workoutId:id,action:confirm ? 'confirm' : 'preview',...(confirm ? {fingerprint:adaptPreview!.fingerprint} : {})})});
      const raw=await response.json();
      if(!raw || typeof raw!=='object' || Array.isArray(raw)) throw new Error('The server response could not be read. Your local plan is unchanged.');
      const result=raw as Record<string,unknown>;
      if(!response.ok) throw new Error(typeof result.error==='string' ? result.error : 'Adaptation is unavailable. Your plan is unchanged.');
      if(confirm) {
        const returned=result.workout;
        if(!returned || typeof returned!=='object' || Array.isArray(returned) || (returned as Workout).id!==id || !Array.isArray((returned as Workout).exercises)) throw new Error('The saved workout response is unavailable. Refresh to restore the server record.');
        const updated=returned as Workout;
        setData(current=>current.partialWorkout?.workoutId!==id && adaptationSignature(current,id)===clientSignature ? {...current,plan:replaceWorkoutRecord(current.plan,id,updated)} : current);
        setAdaptPreview(null);setAdaptMessage("Confirmed changes saved. If you edited preferences during the request, refresh to sync the latest plan.");
      } else {
        if(!Array.isArray(result.changes) || typeof result.fingerprint!=='string' || !/^[a-f0-9]{64}$/.test(result.fingerprint) || typeof result.reason!=='string' || typeof result.title!=='string' || result.workoutId!==id ||
          result.changes.some(change=>!change || typeof change!=='object' || !Number.isInteger(change.index) || typeof change.name!=='string' || !Number.isFinite(change.before) || !Number.isFinite(change.after) || typeof change.unit!=='string' || typeof change.explanation!=='string')) throw new Error('The preview could not be read. Your plan is unchanged.');
        setAdaptPreview({workoutId:id,title:result.title,reason:result.reason,fingerprint:result.fingerprint,changes:result.changes,clientSignature});
      }
    } catch(error) {setAdaptMessage(error instanceof Error ? error.message : 'Could not load this preview. Your plan is unchanged.');}
    finally {adaptLock.current=false;setAdaptBusy(false);}
  };
  const swapProfile = {environments:data.environments,activity:data.activity,experience:data.experience,
    mobilityLevel:data.mealPrefs?.mobilityLevel,pregnancyStatus:data.mealPrefs?.pregnancyStatus,movementsToAvoid:data.mealPrefs?.movementsToAvoid};
  const asymmetry = explicitAsymmetry(data);
  return (
    <div className="page">
      <Header
        eyebrow="YOUR PERSONAL FLOW"
        title="A plan made for your body"
        sub={`${data.days} days per week · ${data.environments.join(" + ")} · ${data.experience}${data.sex ? ` · ${data.sex}` : ""}`}
      />
      <div className="plan-summary">
        <div>
          <span>THIS PHASE</span>
          <b>Foundation & connection</b>
          <small>Weeks 1–2 · Build control before intensity</small>
        </div>
        {asymmetry ? (
          <div>
            <span>YOUR PRIVATE SIDE ADJUSTMENT</span>
            <b>{asymmetry.side} side receives one modest extra set</b>
            <small>“{asymmetry.source}”</small>
            <button
              onClick={() =>
                setData({
                  ...data,
                  asymmetryEnabled: false,
                  plan: generateVisualPlan({
                    ...data,
                    asymmetryEnabled: false,
                  }),
                })
              }
            >
              Disable side adjustment
            </button>
          </div>
        ) : (
          <div>
            <span>PERSONALIZED PROGRAMMING</span>
            <b>Built from your selected goals</b>
            <small>
              Exercise volume follows your activity level, experience,
              environment, and preferences.
            </small>
          </div>
        )}
        <button onClick={() => go("builder")}>Edit preferences</button>
      </div>
      <button
        className="build-own-workout"
        onClick={() => go("custom-workout")}
      >
        ＋ Build my own workout
      </button>
      <div className="program">
        <div className="week-head">
          <h2>Your training week</h2>
          <span>Week 1 of 4</span>
        </div>
        {data.plan.map((w, i) => (
          <article
            className={`workout-card ${open === i ? "open" : ""}`}
            key={w.id || `${w.title}-${i}`}
          >
            <button
              className="workout-head"
              onClick={() => setOpen(open === i ? -1 : i)}
            >
              <span className="workout-num">0{i + 1}</span>
              <span>
                <small>{["MONDAY", "WEDNESDAY", "FRIDAY"][i]}</small>
                <b>{w.title}</b>
                <em>{w.focus}</em>
              </span>
              <span>{w.duration} min　⌄</span>
            </button>
            {open === i && (
              <div className="exercise-list">
                {w.exercises.map((e, j) => (
                  <div key={j} className="exercise-guide-card">
                    <span className="ex-num">{j + 1}</span>
                    <p>
                      <b>{e.name}</b>
                      <small>
                        {e.target} · {e.equipment}
                      </small>
                      <em>{e.why}</em>
                      <span className="exercise-how">
                        <b>How to do it</b>
                        <small>{e.cue}</small>
                        <b>Make it easier</b>
                        <small>{e.modification}</small>
                      </span>
                    </p>
                    <strong>
                      {e.sets} × {e.reps ? `${e.reps} reps` : `${e.seconds}s`}
                    </strong>
                    <FormDiagram name={e.name} />
                    <div className="exercise-substitutions">
                      <button aria-pressed={Boolean(planLocks.exercises[workoutRecordKey(w,i)]?.includes(performanceExerciseId(e)))} disabled={adaptBusy || Boolean(lockError)} onClick={()=>{
                        const id=workoutRecordKey(w,i),movement=performanceExerciseId(e);
                        const locks=planLocks,current=locks.exercises[id] || [];
                        setData({...data,exerciseLocks:{...locks.exercises,[id]:current.includes(movement) ? current.filter(item=>item!==movement) : [...current,movement]}});setAdaptPreview(null);
                      }}>Keep every occurrence of {e.name}</button>
                      <button aria-expanded={swapIndex === `${i}-${j}`} onClick={() => {setSwapIndex(swapIndex === `${i}-${j}` ? null : `${i}-${j}`);setSwapMessage("");}}>Choose an alternative for {e.name}</button>
                      {swapIndex === `${i}-${j}` && <div>
                        {data.partialWorkout?.workoutId === workoutRecordKey(w,i) ? <p>Resume or end this unfinished workout before changing it.</p> : <>
                          <p>{substitutionChoices(e,swapProfile).reason || "Reviewed alternatives for your current setup:"}</p>
                          {substitutionChoices(e,swapProfile).choices.map(choice => <button key={choice.id} onClick={() => {
                            try {
                              const updated = substituteExercise({...w,id:workoutRecordKey(w,i)},j,choice.id,swapProfile,data.partialWorkout?.workoutId);
                              setData({...data,plan:replaceWorkoutRecord(data.plan,workoutRecordKey(w,i),updated)});
                              setSwapIndex(null);setSwapMessage("Alternative saved. Your other exercises and workout history are unchanged.");
                            } catch(error) {setSwapMessage(error instanceof Error ? error.message : "Could not save this alternative. Your workout has not changed.");}
                          }}>{choice.name} · {choice.gear}</button>)}
                        </>}
                      </div>}
                    </div>
                  </div>
                ))}
                <button
                  className="primary"
                  disabled={adaptBusy}
                  onClick={() => {
                    setData({
                      ...data,
                      activeWorkoutId: w.id || `legacy-${i}`,
                    });
                    go("workout");
                  }}
                >
                  ▶ Start this workout
                </button>
                <button disabled={adaptBusy} onClick={() => editWorkout(workoutRecordKey(w, i))}>Edit this workout</button>
                <button aria-pressed={Boolean(planLocks.workouts.includes(workoutRecordKey(w,i)))} disabled={adaptBusy || Boolean(lockError)} onClick={()=>{
                  const id=workoutRecordKey(w,i),locks=planLocks;
                  setData({...data,workoutLocks:locks.workouts.includes(id) ? locks.workouts.filter(item=>item!==id) : [...locks.workouts,id]});setAdaptPreview(null);
                }}>Keep this workout unchanged</button>
                <button disabled={adaptBusy || Boolean(lockError)} onClick={()=>requestAdaptation(workoutRecordKey(w,i))}>{adaptBusy ? 'Checking recorded performance…' : 'Preview feedback-based changes'}</button>
                {lockError && <p role="status">{lockError}</p>}
                {adaptPreview && adaptPreview.workoutId===workoutRecordKey(w,i) && <section className="progress-records" aria-label="Workout adaptation preview">
                  <h3>{adaptPreview.title} · proposed changes</h3><p>{adaptPreview.reason}</p>
                  <ul>{adaptPreview.changes.map(change=><li key={change.index}>{change.name}: {change.before} → {change.after} {change.unit}. {change.explanation}</li>)}</ul>
                  <button className="primary" disabled={adaptBusy || !adaptPreview.changes.length} onClick={()=>requestAdaptation(workoutRecordKey(w,i),true)}>Confirm changes to this workout</button>
                  <button disabled={adaptBusy} onClick={()=>setAdaptPreview(null)}>Keep my current plan</button>
                </section>}
                {adaptMessage && <p role="status">{adaptMessage}</p>}
                {swapMessage && <p role="status">{swapMessage}</p>}
              </div>
            )}
          </article>
        ))}
      </div>
      <div className="language-note">
        <b>A note on waist definition</b>
        <p>
          Flow supports your visual goal through overall movement, core
          strength, posture, and proportion-building. Bodies don’t choose where
          fat changes first, so we focus on what you can meaningfully train.
        </p>
      </div>
    </div>
  );
}

function RouteMap({ points }: { points: RoutePoint[] }) {
  if (!points.length)
    return (
      <section className="route-map empty">
        <span>MAP + ROUTE</span>
        <b>Your path will appear here</b>
        <p>Start outdoors with precise location enabled.</p>
      </section>
    );
  const lats = points.map((point) => point.lat),
    lngs = points.map((point) => point.lng),
    pad = 0.0025,
    minLat = Math.min(...lats) - pad,
    maxLat = Math.max(...lats) + pad,
    minLng = Math.min(...lngs) - pad,
    maxLng = Math.max(...lngs) + pad;
  const plottedSegments = points.reduce<RoutePoint[][]>((segments,point)=>{
    if(!segments.length||point.segmentStart)segments.push([point]);else segments[segments.length-1].push(point);
    return segments;
  },[]).filter(segment=>segment.length>1);
  const plot = (segment:RoutePoint[]) => segment.map(
      (point) =>
        `${((point.lng - minLng) / (maxLng - minLng)) * 100},${100 - ((point.lat - minLat) / (maxLat - minLat)) * 100}`,
    ).join(" ");
  const last = points[points.length - 1],
    src = `https://www.openstreetmap.org/export/embed.html?bbox=${minLng}%2C${minLat}%2C${maxLng}%2C${maxLat}&layer=mapnik&marker=${last.lat}%2C${last.lng}`;
  return (
    <section className="route-map">
      <iframe title="Live OpenStreetMap route" src={src} />
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        aria-label="GPS route line"
      >
        {plottedSegments.map((segment,index)=><polyline key={index} points={plot(segment)} />)}
        <circle
          cx={((last.lng - minLng) / (maxLng - minLng)) * 100}
          cy={100 - ((last.lat - minLat) / (maxLat - minLat)) * 100}
          r="2.1"
        />
      </svg>
      <span>
        LIVE MAP · {points.length} GPS POINT{points.length === 1 ? "" : "S"}
      </span>
    </section>
  );
}

function RunTracker({
  saveRun,
  finishRun,
  close,
  resumeRun,
}: {
  saveRun: (run: RunRecord) => void;
  finishRun: (run: RunRecord) => void;
  close: () => void;
  resumeRun?: RunRecord;
}) {
  const [active, setActive] = useState(false),
    [paused, setPaused] = useState(false),
    [locating, setLocating] = useState(false),
    [seconds, setSeconds] = useState(0),
    [distance, setDistance] = useState(0),
    [currentSpeed, setCurrentSpeed] = useState(0),
    [accuracy, setAccuracy] = useState<number | null>(null),
    [message, setMessage] = useState("GPS begins only when you tap Start."),
    [unit, setUnit] = useState<"mi" | "km">("mi"),
    [activity, setActivity] = useState<OutdoorActivity>(resumeRun?.activity || "Run"),
    [keepAwake, setKeepAwake] = useState(true),
    [wakeStatus, setWakeStatus] = useState<"idle" | "active" | "unsupported" | "blocked">("idle"),
    [route, setRoute] = useState<RoutePoint[]>([]);
  const watchRef = useRef<number | null>(null),
    lastRef = useRef<RoutePoint | null>(null),
    accumulatedMsRef=useRef(0),
    activeStartedAtRef=useRef<number|null>(null),
    recordIdRef=useRef(newPrivateId("run")),
    startedAtRef=useRef(new Date().toISOString()),
    routeRef=useRef<RoutePoint[]>([]),
    distanceRef=useRef(0),
    lastAcceptedPerfRef=useRef<number|null>(null),
    wakeLockRef=useRef<{release:()=>Promise<void>;addEventListener:(type:string,listener:()=>void)=>void}|null>(null);
  const snapshot=(status:"completed"|"unfinished"="unfinished")=>{
    const durationSeconds=Math.max(elapsedActiveSeconds(accumulatedMsRef.current,activeStartedAtRef.current,performance.now(),activeStartedAtRef.current!==null),verifiedRouteSeconds(routeRef.current));
    if(routeRef.current.length<2||distanceRef.current<=0||durationSeconds<=0)return null;
    return {id:recordIdRef.current,date:startedAtRef.current,durationSeconds,distanceMeters:distanceRef.current,averageSpeedMps:distanceRef.current/durationSeconds,activity,route:routeRef.current,status} satisfies RunRecord;
  };
  const syncElapsed=()=>setSeconds(elapsedActiveSeconds(accumulatedMsRef.current,activeStartedAtRef.current,performance.now(),activeStartedAtRef.current!==null));
  const stopWatch = () => {
    if (watchRef.current !== null && "geolocation" in navigator) {
      navigator.geolocation.clearWatch(watchRef.current);
      watchRef.current = null;
    }
  };
  const releaseWakeLock=async()=>{
    const lock=wakeLockRef.current;wakeLockRef.current=null;
    if(lock)try{await lock.release();}catch{/* The browser may already have released it. */}
    setWakeStatus("idle");
  };
  const requestWakeLock=async()=>{
    if(!keepAwake||!active||paused||document.visibilityState!=="visible")return;
    if(!("wakeLock" in navigator)){setWakeStatus("unsupported");return;}
    try{
      const lock=await (navigator as Navigator & {wakeLock:{request:(type:"screen")=>Promise<{release:()=>Promise<void>;addEventListener:(type:string,listener:()=>void)=>void}>}}).wakeLock.request("screen");
      wakeLockRef.current=lock;setWakeStatus("active");
      lock.addEventListener("release",()=>{if(wakeLockRef.current===lock){wakeLockRef.current=null;setWakeStatus("idle");}});
    }catch{setWakeStatus("blocked");}
  };
  const beginWatch = () => {
    if (!("geolocation" in navigator)) {
      setMessage(
        "GPS tracking is not supported by this browser. Try a device with precise location services.",
      );
      setLocating(false);
      return false;
    }
    setLocating(true);
    setMessage("Finding an accurate GPS signal…");
    watchRef.current = navigator.geolocation.watchPosition(
      (position) => {
        const point = {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          time: position.timestamp,
          accuracy: position.coords.accuracy,
        };
        setAccuracy(position.coords.accuracy);
        if (position.coords.accuracy > 60) {
          setMessage(
            `GPS accuracy is ±${Math.round(position.coords.accuracy)} m. Tracking has not started—move outdoors under open sky and retry.`,
          );
          return;
        }
        setLocating(false);
        const previous = lastRef.current;
        const evaluation=evaluateGpsSample(previous,point,activity);
        if(!evaluation.accepted){setCurrentSpeed(0);return;}
        const acceptedNow=performance.now();
        if(evaluation.segmentStart&&previous&&activeStartedAtRef.current!==null&&lastAcceptedPerfRef.current!==null){accumulatedMsRef.current+=Math.max(0,lastAcceptedPerfRef.current-activeStartedAtRef.current);activeStartedAtRef.current=acceptedNow;}
        if(activeStartedAtRef.current===null)activeStartedAtRef.current=acceptedNow;
        lastAcceptedPerfRef.current=acceptedNow;
        setActive(true);setPaused(false);
        setCurrentSpeed(evaluation.speedMps);
        const accepted={...point,segmentStart:evaluation.segmentStart};
        routeRef.current=[...routeRef.current,accepted];setRoute(routeRef.current);
        if(evaluation.distanceMeters>0){distanceRef.current+=evaluation.distanceMeters;setDistance(distanceRef.current);}
        lastRef.current = point;
        setMessage(
          position.coords.accuracy <= 25
            ? "GPS signal is strong."
            : "GPS connected. Accuracy is acceptable, but open sky may improve it.",
        );
      },
      (error) => {
        if(activeStartedAtRef.current!==null){accumulatedMsRef.current+=Math.max(0,(lastAcceptedPerfRef.current??performance.now())-activeStartedAtRef.current);activeStartedAtRef.current=null;syncElapsed();}
        stopWatch();
        setLocating(false);
        setActive(false);
        setPaused(false);
        setMessage(
          error.code === 1
            ? "Location access is off. Enable Precise Location for this browser in your device settings, then tap Retry GPS."
            : error.code === 2
              ? "GPS is unavailable. Move outdoors, check Location Services, and retry."
              : "GPS permission or signal timed out. Keep the tracker in view and retry.",
        );
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 },
    );
    return true;
  };
  useEffect(() => {
    if (!active || paused) return;
    syncElapsed();
    const timer = setInterval(syncElapsed, 250);
    return () => clearInterval(timer);
  }, [active, paused]);
  useEffect(()=>{
    if(active&&!paused&&keepAwake)void requestWakeLock();else void releaseWakeLock();
    return()=>{void releaseWakeLock();};
  },[active,paused,keepAwake]);
  useEffect(()=>{
    if(!active&&!paused)return;
    const persist=()=>{const record=snapshot();if(record)saveRun(record);};
    persist();const timer=setInterval(persist,2000);return()=>{clearInterval(timer);persist();};
  },[active,paused,activity]);
  useEffect(()=>{
    const preserve=()=>{const record=snapshot();if(record)saveRun(record);};
    const visibility=()=>{
      preserve();
      if(document.visibilityState==="visible"&&active&&!paused){
        lastRef.current=null;
        if(watchRef.current===null)beginWatch();
        void requestWakeLock();
      }
    };
    window.addEventListener("pagehide",preserve);
    document.addEventListener("visibilitychange",visibility);
    return()=>{window.removeEventListener("pagehide",preserve);document.removeEventListener("visibilitychange",visibility);};
  },[active,paused,activity,keepAwake]);
  useEffect(()=>()=>{stopWatch();void releaseWakeLock();},[]);
  useEffect(()=>{
    if(!resumeRun||resumeRun.status!=="unfinished"||!resumeRun.route?.length)return;
    const restoredRoute=resumeRun.route;
    routeRef.current=restoredRoute;setRoute(restoredRoute);
    distanceRef.current=resumeRun.distanceMeters;setDistance(resumeRun.distanceMeters);
    accumulatedMsRef.current=resumeRun.durationSeconds*1000;setSeconds(resumeRun.durationSeconds);
    recordIdRef.current=resumeRun.id;startedAtRef.current=resumeRun.date;
    lastRef.current=null;activeStartedAtRef.current=null;lastAcceptedPerfRef.current=null;
    setActivity(resumeRun.activity||"Run");setActive(true);setPaused(true);
    setMessage("Your unfinished activity was restored. Tap Resume when you are ready to reconnect GPS.");
  },[]);
  const start = () => {
    lastRef.current = null;
    setRoute([]);
    setDistance(0);
    distanceRef.current=0;
    setSeconds(0);
    routeRef.current=[];
    recordIdRef.current=newPrivateId("run");
    startedAtRef.current=new Date().toISOString();
    accumulatedMsRef.current=0;
    activeStartedAtRef.current=null;
    lastAcceptedPerfRef.current=null;
    beginWatch();
  };
  const togglePause = () => {
    if (paused) {
      lastRef.current = null;
      beginWatch();
    } else {
      if(activeStartedAtRef.current!==null){accumulatedMsRef.current+=Math.max(0,performance.now()-activeStartedAtRef.current);activeStartedAtRef.current=null;syncElapsed();}
      stopWatch();
      setCurrentSpeed(0);
      setPaused(true);
    }
  };
  const finish = () => {
    const exactSeconds=Math.max(elapsedActiveSeconds(accumulatedMsRef.current,activeStartedAtRef.current,performance.now(),activeStartedAtRef.current!==null),verifiedRouteSeconds(routeRef.current));
    if (route.length < 2 || distance <= 0 || exactSeconds <= 0) return;
    stopWatch();
    void releaseWakeLock();
    const run: RunRecord = {id:recordIdRef.current,date:startedAtRef.current,durationSeconds:exactSeconds,distanceMeters:distanceRef.current,averageSpeedMps:distanceRef.current/exactSeconds,activity,route:routeRef.current,status:"completed"};
    finishRun(run);
  };
  const requestClose = () => {
    if (!active && !locating) {
      close();
      return;
    }
    if (
      confirm(
        "Close tracker? Verified movement already recorded will stay in Progress as an unfinished activity. Choose Cancel to keep tracking.",
      )
    ) {
      if(activeStartedAtRef.current!==null){accumulatedMsRef.current+=Math.max(0,performance.now()-activeStartedAtRef.current);activeStartedAtRef.current=null;}
      const record=snapshot();if(record)saveRun(record);
      stopWatch();
      void releaseWakeLock();
      close();
    }
  };
  const distanceValue = metersToDistance(distance,unit);
  const averageSpeed = seconds ? distance / seconds : 0;
  const pace = formatPace(seconds,distance,unit);
  return (
    <div className="run-tracker page">
      <header className="run-header">
        <button onClick={requestClose} aria-label="Close outdoor tracker">
          ×
        </button>
        <div>
          <span>FREE GPS OUTDOOR TRACKER</span>
          <h1>Move with your flow.</h1>
          <p>Track your activity, speed, distance, and path on the live map.</p>
        </div>
        <div className="unit-toggle" role="group" aria-label="Distance unit">
          <button
            aria-pressed={unit === "mi"}
            className={unit === "mi" ? "selected" : ""}
            onClick={() => setUnit("mi")}
          >
            MI
          </button>
          <button
            aria-pressed={unit === "km"}
            className={unit === "km" ? "selected" : ""}
            onClick={() => setUnit("km")}
          >
            KM
          </button>
        </div>
      </header>
      <div
        className="activity-types"
        role="group"
        aria-label="Outdoor activity type"
      >
        {(["Run", "Jog", "Walk", "Bike ride"] as OutdoorActivity[]).map(
          (option) => (
            <button
              key={option}
              className={activity === option ? "selected" : ""}
              disabled={active}
              onClick={() => setActivity(option)}
            >
              {option === "Bike ride"
                ? "🚲"
                : option === "Walk"
                  ? "🚶"
                  : option === "Jog"
                    ? "🏃"
                    : "↟"}{" "}
              {option}
            </button>
          ),
        )}
      </div>
      <RouteMap points={route} />
      <section className={`run-orb ${active && !paused ? "tracking" : ""}`}>
        <span>
          {paused
            ? `${activity.toUpperCase()} PAUSED`
            : active
              ? `TRACKING ${activity.toUpperCase()}`
              : "READY WHEN YOU ARE"}
        </span>
        <b>{format(seconds)}</b>
        <small>ELAPSED TIME</small>
        <i />
      </section>
      <section className="run-metrics">
        <article>
          <span>DISTANCE</span>
          <b>{distanceValue.toFixed(2)}</b>
          <small>{unit}</small>
        </article>
        <article>
          <span>CURRENT SPEED</span>
          <b>{metersPerSecondToSpeed(currentSpeed,unit).toFixed(1)}</b>
          <small>{unit === "mi" ? "mph" : "km/h"}</small>
        </article>
        <article>
          <span>AVERAGE SPEED</span>
          <b>{metersPerSecondToSpeed(averageSpeed,unit).toFixed(1)}</b>
          <small>{unit === "mi" ? "mph" : "km/h"}</small>
        </article>
        <article>
          <span>AVERAGE PACE</span>
          <b>{pace}</b>
          <small>min/{unit}</small>
        </article>
      </section>
      <div className="gps-status">
        <i className={accuracy !== null && accuracy <= 25 ? "strong" : ""} />
        <p>
          <b>{message}</b>
          {accuracy !== null && (
            <small>Estimated accuracy: ±{Math.round(accuracy)} m</small>
          )}
        </p>
      </div>
      <label className="tracker-awake-control">
        <input type="checkbox" checked={keepAwake} onChange={(event)=>setKeepAwake(event.target.checked)} />
        <span>
          <b>Keep screen awake while tracking</b>
          <small>{wakeStatus==="active"?"Screen wake lock is active.":wakeStatus==="unsupported"?"This browser cannot prevent screen lock. Your activity will be saved and can be resumed.":wakeStatus==="blocked"?"Your browser blocked screen wake. Keep FlowHF visible for the most reliable GPS.":"Turns on after GPS tracking starts."}</small>
        </span>
      </label>
      <section className="run-controls">
        {!active ? (
          <button className="primary" disabled={locating} onClick={start}>
            {locating
              ? "Finding precise GPS…"
              : message.includes("off") ||
                  message.includes("unavailable") ||
                  message.includes("timed out")
                ? "Retry GPS"
                : `▶ Start ${activity.toLowerCase()}`}
          </button>
        ) : (
          <>
            <button className="secondary" onClick={togglePause}>
              {paused ? "▶ Resume" : "Ⅱ Pause"}
            </button>
            <button
              className="finish-run"
              onClick={finish}
              disabled={route.length < 2 || distance <= 0 || seconds <= 0}
            >
              ✓ Finish & save
            </button>
          </>
        )}
        <p>
          Tracking starts only after a valid GPS sample. Enable precise location
          in browser and device settings; denied or low-accuracy access never
          starts the timer. If your phone suspends browser GPS, FlowHF preserves
          the activity and reconnects without drawing false distance across the gap.
        </p>
      </section>
      {(active || seconds > 0) && (
        <section className="run-splits">
          <span>LIVE SUMMARY</span>
          <div>
            <b>
              {distanceValue.toFixed(2)} {unit}
            </b>
            <small>in {format(seconds)}</small>
          </div>
          <div>
            <b>
              {pace} min/{unit}
            </b>
            <small>average pace</small>
          </div>
        </section>
      )}
    </div>
  );
}

function Live({
  workout,
  partial,
  savePartial,
  discardPartial,
  finish,
  exit,
}: {
  workout: Workout;
  partial?: PartialWorkout;
  savePartial: (draft: PartialWorkout) => void;
  discardPartial: () => void;
  finish: (session: WorkoutSession) => void;
  exit: () => void;
}) {
  const workoutId =
    workout.id || `legacy-${workout.title.toLowerCase().replace(/\W+/g, "-")}`;
  const invalidRestore = partial?.workoutId === workoutId && !canRestoreWorkoutDraft(partial, workoutId, workout);
  const restored = canRestoreWorkoutDraft(partial, workoutId, workout) ? partial : undefined;
  const [ei, setEi] = useState(restored?.exerciseIndex || 0),
    [setNo, setSetNo] = useState(restored?.setNumber || 1),
    [running, setRunning] = useState(false),
    [resting, setResting] = useState(restored?.resting || false),
    [voice, setVoice] = useState(true),
    [autoProgress, setAutoProgress] = useState(restored?.autoProgress ?? true),
    [repsCompleted, setRepsCompleted] = useState(restored?.repsCompleted || 0),
    [paused, setPaused] = useState(true),
    [activeSeconds, setActiveSeconds] = useState(restored?.activeSeconds || 0),
    [movementSeconds, setMovementSeconds] = useState(restored?.movementSeconds || 0),
    [performances, setPerformances] = useState<ExercisePerformance[]>(
      restored?.performances || [],
    ),
    [exitOpen, setExitOpen] = useState(!!restored && workoutTargetsMet(workout, restored.performances)),
    [completionReady, setCompletionReady] = useState(!!restored && workoutTargetsMet(workout, restored.performances));
  const ex = workout.exercises[ei];
  const base = resting ? ex.rest : ex.seconds || 0;
  const [time, setTime] = useState(() => Math.ceil(workoutClockRemaining(createWorkoutClock({
    ...restored, originalTargetSeconds: ex.seconds || 0,
    restRemaining: restored?.resting ? restored.timeRemaining : 0,
  }, 0))));
  const sessionId = useRef(restored?.id || newPrivateId("session"));
  const startedAt = useRef(restored?.startedAt || new Date().toISOString());
  useEffect(()=>{void trackProductEvent("workout_started",{screen:"live_workout"});},[]);
  const clockNow = () => performance.now();
  const clockRef = useRef(createWorkoutClock({
    ...restored, originalTargetSeconds: ex.seconds || 0,
    restRemaining: restored?.resting ? restored.timeRemaining : 0,
  }, clockNow()));
  const [selectedTargetSeconds, setSelectedTargetSeconds] = useState(clockRef.current.selectedTargetSeconds);
  const transitionKey = useRef(`${ei}:${setNo}:${resting ? "rest" : "movement"}`);
  const closedSession = useRef(false);
  const savePartialRef = useRef(savePartial);
  savePartialRef.current = savePartial;
  const draftStateRef = useRef({ exerciseIndex: ei, setNumber: setNo, repsCompleted, performances, autoProgress });
  draftStateRef.current = { exerciseIndex: ei, setNumber: setNo, repsCompleted, performances, autoProgress };
  const syncClock = () => {
    clockRef.current = tickWorkoutClock(clockRef.current, clockNow());
    setActiveSeconds(clockRef.current.activeSeconds);
    setMovementSeconds(clockRef.current.movementSeconds);
    setTime(Math.ceil(workoutClockRemaining(clockRef.current)));
    setSelectedTargetSeconds(clockRef.current.selectedTargetSeconds);
    return clockRef.current;
  };
  const pauseClock = (value: boolean) => {
    clockRef.current = pauseWorkoutClock(clockRef.current, value, clockNow());
    syncClock();
    setPaused(value);
    if (value) setRunning(false);
  };
  const saveCurrentDraft = () => {
    if (closedSession.current || invalidRestore) return;
    clockRef.current = tickWorkoutClock(clockRef.current, clockNow());
    savePartialRef.current({
      id: sessionId.current, workoutId, workoutTitle: workout.title,
      startedAt: startedAt.current, ...draftStateRef.current, ...workoutClockDraft(clockRef.current),
    });
  };
  const delayedSetCompletion = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (delayedSetCompletion.current) clearTimeout(delayedSetCompletion.current);
  }, [ei, setNo, paused, exitOpen, autoProgress]);
  const workoutExitDialogRef = useRef<HTMLElement>(null);
  const workoutCloseRef = useRef<HTMLButtonElement>(null);
  const closeExitDialog = () => {
    if (!completionReady && transitionKey.current === "finished")
      transitionKey.current = `${ei}:${setNo}:${resting ? "rest" : "movement"}`;
    setExitOpen(false);
  };
  useEffect(() => {
    if (!exitOpen || !workoutExitDialogRef.current) return;
    return containDialog(workoutExitDialogRef.current, workoutCloseRef.current, closeExitDialog);
  }, [exitOpen]);
  useEffect(() => {
    clockRef.current = pauseWorkoutClock(clockRef.current, paused || exitOpen || completionReady, clockNow());
  }, [paused, exitOpen, completionReady]);
  useEffect(() => {
    // One retained interval: render updates cannot continually cancel autosave.
    if (invalidRestore) return;
    let lastSaved = clockNow();
    const timer = setInterval(() => {
      syncClock();
      if (clockNow() - lastSaved >= 5000) {
        saveCurrentDraft();
        lastSaved = clockNow();
      }
    }, 250);
    const preserve = () => {
      clockRef.current = pauseWorkoutClock(clockRef.current, true, clockNow());
      setPaused(true); setRunning(false); saveCurrentDraft();
    };
    const visibility = () => { if (document.visibilityState === "hidden") preserve(); };
    window.addEventListener("pagehide", preserve);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      clearInterval(timer);
      window.removeEventListener("pagehide", preserve);
      document.removeEventListener("visibilitychange", visibility);
      clockRef.current = pauseWorkoutClock(clockRef.current, true, clockNow());
      saveCurrentDraft();
    };
  }, []);
  useEffect(() => {
    if (!running || paused || exitOpen || time !== 0) return;
    if (!resting && ex.seconds && movementSeconds < selectedTargetSeconds) return;
    if (autoProgress) resting ? advance() : done();
    else {
      setRunning(false);
      pauseClock(true);
    }
  }, [time, running, paused, exitOpen, resting, autoProgress, movementSeconds, selectedTargetSeconds]);
  const say = (x: string) => {
    if (voice && "speechSynthesis" in window) {
      speechSynthesis.cancel();
      speechSynthesis.speak(new SpeechSynthesisUtterance(x));
    }
  };
  useEffect(() => {
    const phase = ei === 0 ? "Warm up" : "Exercise";
    say(
      `${phase}: ${ex.name}. ${ex.cue}. Set ${setNo} of ${ex.sets}. ${ex.reps ? `${ex.reps} repetitions` : `${ex.seconds} seconds`}.`,
    );
  }, [ei]);
  useEffect(() => {
    if (running && time === 10) say("10 seconds remaining.");
    if (running && resting && time === 5)
      say(
        `${setNo < ex.sets ? ex.name : workout.exercises[ei + 1]?.name || "Cool down"} starting in five seconds.`,
      );
  }, [time]);
  const advance = (records: ExercisePerformance[] = performances) => {
    if (transitionKey.current !== `${ei}:${setNo}:${resting ? "rest" : "movement"}`) return;
    const nextIndex = setNo < ex.sets ? ei : Math.min(ei + 1, workout.exercises.length - 1);
    const nextSet = setNo < ex.sets ? setNo + 1 : 1;
    const atEnd = setNo >= ex.sets && ei >= workout.exercises.length - 1;
    transitionKey.current = atEnd ? "finished" : `${nextIndex}:${nextSet}:movement`;
    setResting(false); setRunning(false); setRepsCompleted(0);
    clockRef.current = changeWorkoutClockPhase(clockRef.current, {
      targetSeconds: workout.exercises[nextIndex].seconds || 0, paused: atEnd || !autoProgress,
    }, clockNow());
    syncClock();
    if (atEnd) {
      setCompletionReady(workoutTargetsMet(workout, records));
      setPaused(true); setExitOpen(true);
    } else {
      setEi(nextIndex); setSetNo(nextSet); setPaused(!autoProgress);
      setRunning(autoProgress && !!workout.exercises[nextIndex].seconds);
      say(`Next: ${workout.exercises[nextIndex].name}. Set ${nextSet}.`);
    }
  };
  const done = (completedReps = repsCompleted) => {
    if (delayedSetCompletion.current) {
      clearTimeout(delayedSetCompletion.current);
      delayedSetCompletion.current = null;
    }
    if (transitionKey.current !== `${ei}:${setNo}:movement` || resting) return;
    const actualClock = syncClock();
    let records = performances;
    if (!resting) {
      const reps = ex.reps ? completedReps : 0;
      const seconds = ex.seconds ? actualClock.movementSeconds : 0;
      if (!setTargetMet({ ...ex, seconds: actualClock.selectedTargetSeconds }, reps, seconds)) return;
      if (
        !performances.some(
          (item) => item.exerciseIndex === ei && item.setNumber === setNo,
        )
      ) {
        const record = {
            exerciseName: ex.name,
            exerciseId: performanceExerciseId(ex),
            exerciseIndex: ei,
            side: ex.side,
            reps,
            ...(ex.seconds ? { seconds, originalTargetSeconds: ex.seconds, selectedTargetSeconds: actualClock.selectedTargetSeconds } : {}),
            setNumber: setNo,
            recordedAt: new Date().toISOString(),
          };
        records = [...performances, record];
        setPerformances((items) => items.some((item) => item.exerciseIndex === ei && item.setNumber === setNo) ? items : [...items, record]);
      }
    }
    if (ex.rest) {
      transitionKey.current = `${ei}:${setNo}:rest`;
      clockRef.current = changeWorkoutClockPhase(clockRef.current, { resting: true, restSeconds: ex.rest, paused: false }, clockNow());
      syncClock();
      setPaused(false);
      setResting(true);
      setRunning(true);
      say(`Rest for ${ex.rest} seconds.`);
    } else advance(records);
  };
  const countRep = () => {
    if (resting || paused || !ex.reps || repsCompleted >= ex.reps) return;
    const next = Math.min(ex.reps, repsCompleted + 1);
    setRepsCompleted(next);
    if (next === ex.reps) {
      say(`Target complete. ${ex.reps} repetitions.`);
      if (autoProgress) delayedSetCompletion.current = setTimeout(() => done(next), 350);
    } else if (next % 5 === 0 || next === ex.reps - 1) say(`${next}`);
  };
  if (invalidRestore) return <section className="workout-exit-dialog">
    <h1>Saved workout needs review</h1>
    <p role="alert">This draft does not match a valid position or target in this workout. Its saved information has not been changed, and no completion or exercise time has been invented.</p>
    <button className="primary" onClick={exit}>Back to my plan</button>
  </section>;
  return (
    <div className="live">
      <header>
        <button
          onClick={() => {
            pauseClock(true);
            setCompletionReady(workoutTargetsMet(workout, performances));
            setExitOpen(true);
          }}
          aria-label="Close workout"
          ref={workoutCloseRef}
        >
          ×
        </button>
        <div>
          <span>FLOW IN PROGRESS</span>
          <b>{workout.title}</b>
        </div>
        <button
          className={voice ? "voice-on" : ""}
          aria-label={
            voice ? "Mute voice announcements" : "Enable voice announcements"
          }
          aria-pressed={voice}
          onClick={() => setVoice(!voice)}
        >
          ◖)) <span>{voice ? "ON" : "OFF"}</span>
        </button>
        <button
          className={autoProgress ? "auto-on" : ""}
          aria-pressed={autoProgress}
          onClick={() => setAutoProgress((value) => !value)}
        >
          AUTO <span>{autoProgress ? "ON" : "OFF"}</span>
        </button>
      </header>
      <div className="live-progress">
        <i>
          <u
            style={{
              width: `${((ei + setNo / ex.sets) / workout.exercises.length) * 100}%`,
            }}
          />
        </i>
        <span>
          {Math.round(
            ((ei + setNo / ex.sets) / workout.exercises.length) * 100,
          )}
          %
        </span>
      </div>
      <div className="live-body">
        <section className="demo">
          <span>
            {ei === 0 ? "WARM-UP DEMONSTRATION" : "EXERCISE DEMONSTRATION"}
          </span>
          <h3>{ex.name}</h3>
          <FormDiagram name={ex.name} />
          <div className="demo-steps">
            <b>1 · Start</b>
            <p>
              {ex.side ? `Set up on the ${ex.side.toLowerCase()} side. ` : ""}
              {ex.equipment === "None"
                ? "Stand or sit tall with a comfortable base."
                : `Set up securely with ${ex.equipment.toLowerCase()}.`}
            </p>
            <b>2 · Move</b>
            <p>{ex.cue}</p>
            <b>3 · Breathe</b>
            <p>Exhale through the effort; inhale as you return with control.</p>
          </div>
          <button
            onClick={() =>
              say(
                `${ei === 0 ? "Warm up" : "Exercise"}: ${ex.name}. ${ex.cue}. ${ex.reps ? `${ex.reps} repetitions` : `${ex.seconds} seconds`}.`,
              )
            }
          >
            🔊 Repeat full instructions
          </button>
        </section>
        <section className="current">
          <span>{resting ? "REST" : "CURRENT EXERCISE"}</span>
          <h1>{resting ? `Rest — ${format(time)}` : ex.name}</h1>
          <p className="target">◎ {ex.target}</p>
          {!resting && (
            <>
              <div
                className="mobile-live-visual"
                aria-label={`Current exercise form for ${ex.name}`}
              >
                <FormDiagram name={ex.name} />
                <p>
                  <b>How to move</b>
                  {ex.cue}
                </p>
              </div>
              <div className="set-rep">
                <div>
                  <small>SET</small>
                  <b>
                    {setNo} <i>of {ex.sets}</i>
                  </b>
                </div>
                <div>
                  <small>{ex.reps ? "REPS" : "TIME"}</small>
                  <b>{ex.reps || format(time)}</b>
                </div>
              </div>
              {ex.reps && (
                <button
                  className="rep-counter"
                  disabled={paused}
                  onClick={countRep}
                  aria-label={`Count repetition. ${repsCompleted} of ${ex.reps} complete`}
                >
                  <small>{paused ? "PAUSED — GET SET" : "TAP TO COUNT"}</small>
                  <b>
                    {repsCompleted}
                    <i> / {ex.reps}</i>
                  </b>
                  <span>
                    {repsCompleted >= ex.reps
                      ? autoProgress
                        ? "Moving to rest…"
                        : "Target complete"
                      : `${ex.reps - repsCompleted} remaining`}
                  </span>
                </button>
              )}
              <div className="cue">
                <span>✦</span>
                <p>
                  <b>FLOW CUE</b>
                  {ex.cue}
                </p>
                <button aria-label={`Repeat instructions for ${ex.name}`} onClick={() => say(`${ex.name}. ${ex.cue}`)}>
                  ◖))
                </button>
              </div>
            </>
          )}
          {resting && (
            <div className="rest-next">
              <small>NEXT</small>
              <b>
                {setNo < ex.sets
                  ? `${ex.name} · Set ${setNo + 1}`
                  : workout.exercises[ei + 1]?.name || "Cool-down"}
              </b>
            </div>
          )}
          <div className="live-actions">
            <button
              className={`setup-pause ${paused ? "ready" : ""}`}
              onClick={() => {
                if (paused) {
                  pauseClock(false);
                  if (ex.seconds || resting) setRunning(true);
                  say(`${resting ? "Rest timer" : ex.name} resumed.`);
                } else {
                  pauseClock(true);
                  say("Workout paused. Take your time to get set.");
                }
              }}
            >
              {paused ? "▶ START / RESUME" : "Ⅱ PAUSE / GET SET"}
            </button>
            {ex.seconds && !resting && (
              <button
                className="circle"
                onClick={() => {
                  pauseClock(!paused);
                  setRunning(paused);
                }}
              >
                {running ? "Ⅱ" : "▶"}
              </button>
            )}
            <button className="finish-set" disabled={!resting && !setTargetMet({ ...ex, seconds: selectedTargetSeconds }, repsCompleted, movementSeconds)} aria-describedby={!resting ? "set-completion-guidance" : undefined} onClick={() => resting ? advance() : done()}>
              {resting ? "Skip rest" : "Finish set"} →
            </button>
            {!resting && <small id="set-completion-guidance">{ex.reps ? `Count ${ex.reps} repetitions to finish this set.` : `Complete ${selectedTargetSeconds} active seconds to finish this set.`}</small>}
            {!!ex.seconds && selectedTargetSeconds !== ex.seconds && <small role="status">Adjusted target: {selectedTargetSeconds} seconds · Original: {ex.seconds} seconds. Actual active time is recorded separately.</small>}
          </div>
          <div className="minor-actions">
            <button
              onClick={() => {
                const index = Math.max(0, ei - 1);
                transitionKey.current = `${index}:1:movement`;
                clockRef.current = changeWorkoutClockPhase(clockRef.current, { targetSeconds: workout.exercises[index].seconds || 0, paused: true }, clockNow());
                syncClock(); setEi(index); setSetNo(1); setResting(false);
                setRepsCompleted(0); setPaused(true); setRunning(false); setCompletionReady(false);
              }}
            >
              ← Previous
            </button>
            {base > 0 && (
              <button onClick={() => { clockRef.current = adjustWorkoutClock(clockRef.current, -15, clockNow()); syncClock(); }}>
                −15 sec
              </button>
            )}
            {base > 0 && (
              <button onClick={() => { clockRef.current = adjustWorkoutClock(clockRef.current, 15, clockNow()); syncClock(); }}>+15 sec</button>
            )}
            <button onClick={() => advance()}>Skip →</button>
          </div>
        </section>
        <aside className="up-next">
          <span>UP NEXT</span>
          <b>
            {setNo < ex.sets
              ? ex.name
              : workout.exercises[ei + 1]?.name || "Cool-down"}
          </b>
          <small>
            {setNo < ex.sets
              ? `Set ${setNo + 1} of ${ex.sets}`
              : "Next movement"}
          </small>
          <hr />
          <span>WHY IT’S HERE</span>
          <p>{ex.why}</p>
          <span>EASIER OPTION</span>
          <p>{ex.modification}</p>
        </aside>
      </div>
      {exitOpen && (
        <div className="workout-exit-backdrop" role="presentation">
          <section
            className="workout-exit-dialog"
            ref={workoutExitDialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby="workout-exit-title"
            aria-describedby="workout-exit-description"
          >
            <h2 id="workout-exit-title">
              {completionReady
                ? "Finish this workout?"
                : "What would you like to do?"}
            </h2>
            <p id="workout-exit-description">
              {completionReady
                ? `Flow will record ${format(activeSeconds)} of active exercise time and count this workout once.`
                : "A partial workout never changes completed workouts, streaks, minutes, or progress."}
            </p>
            {!completionReady && (
              <button
                className="primary"
                onClick={() => {
                  saveCurrentDraft();
                  exit();
                }}
              >
                Resume later
              </button>
            )}
            <button
              className={completionReady ? "primary" : "secondary"}
              onClick={() => {
                if (closedSession.current) return;
                if (completionReady && workoutTargetsMet(workout, performances)) {
                  const currentClock = syncClock();
                  closedSession.current = true;
                  finish({
                    id: sessionId.current,
                    workoutId,
                    workoutTitle: workout.title,
                    startedAt: startedAt.current,
                    completedAt: new Date().toISOString(),
                    activeSeconds: currentClock.activeSeconds,
                    status: "completed",
                    performances,
                  });
                } else {
                  closedSession.current = true;
                  discardPartial();
                }
              }}
            >
              {completionReady ? "Finish workout" : "End without completing"}
            </button>
            {!completionReady && (
              <button
                onClick={() => {
                  closeExitDialog();
                }}
              >
                Keep working out
              </button>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
const formLibraries = [
  {
    src: "/exercise-form-library.png",
    names: [
      "forward water walking",
      "backward water walking",
      "standing hip abduction",
      "diagonal kick-backs",
      "straight-leg kick-backs",
      "knee drive to kick-back",
      "submerged step-ups",
      "supported single-leg squat",
      "water rows",
      "water lat pull-downs",
      "straight-arm water pull-downs",
      "reverse water fly",
      "standing abdominal bracing",
      "controlled stomach vacuum",
      "knee-to-chest marches",
      "pool-wall flutter kicks",
    ],
  },
  {
    src: "/exercise-bed-chair-floor.png",
    names: [
      "bed glute bridge",
      "bed heel slide",
      "side-lying leg lift",
      "seated bed march",
      "chair sit-to-stand",
      "seated chair row",
      "chair-supported calf raise",
      "seated knee extension",
      "bird dog",
      "dead bug",
      "clamshell",
      "modified knee push-up",
      "wall push-up",
      "standing side bend",
      "walking posture",
      "standing balance",
    ],
  },
  {
    src: "/exercise-gym-equipment.png",
    names: [
      "goblet squat",
      "romanian deadlift",
      "one-arm dumbbell row",
      "dumbbell shoulder press",
      "band lateral walk",
      "band chest press",
      "band pull-apart",
      "band glute kick-back",
      "leg press",
      "seated cable row",
      "lat pull-down machine",
      "chest press machine",
      "gym step-up",
      "incline bench push-up",
      "walking lunge",
      "bodyweight squat",
    ],
  },
  {
    src: "/exercise-mobility-dance-pole.png",
    names: [
      "cat-cow",
      "child's pose",
      "hip flexor stretch",
      "seated hamstring stretch",
      "thoracic rotation",
      "ankle mobility",
      "yoga flow",
      "dance side step",
      "dance knee lift",
      "grapevine",
      "pole-supported squat",
      "pole-supported calf raise",
      "pole-supported standing balance",
      "pole walk-around",
      "overhead reach",
      "wall angel",
    ],
  },
];
function FormDiagram({ name }: { name: string }) {
  const n = name.toLowerCase();
  let lib = formLibraries[0],
    index = -1;
  for (const candidate of formLibraries) {
    const match = candidate.names.findIndex(
      (x) => n.includes(x) || x.includes(n),
    );
    if (match >= 0) {
      lib = candidate;
      index = match;
      break;
    }
  }
  if (index < 0) index = 0;
  const col = index % 4,
    row = Math.floor(index / 4);
  return (
    <figure className="real-form-diagram">
      <div
        style={{
          backgroundImage: `url(${lib.src})`,
          backgroundPosition: `${col * 33.333}% ${row * 33.333}%`,
        }}
        role="img"
        aria-label={`Start and finish form diagram for ${name}`}
      />
      <figcaption>Start and finish positions · follow the arrow</figcaption>
    </figure>
  );
}
function MovePicture({ name }: { name: string }) {
  const kind = /walk|march/i.test(name)
    ? "walk"
    : /row|pull|fly/i.test(name)
      ? "pull"
      : /kick|abduction/i.test(name)
        ? "kick"
        : /squat|step/i.test(name)
          ? "squat"
          : /brace|vacuum/i.test(name)
            ? "brace"
            : "move";
  return (
    <div className={`move-picture ${kind}`}>
      <div>
        <span>START</span>
        <div className="pose">
          <i />
          <b />
          <em />
          <u />
        </div>
      </div>
      <strong>→</strong>
      <div>
        <span>MOVE</span>
        <div className="pose end">
          <i />
          <b />
          <em />
          <u />
        </div>
      </div>
    </div>
  );
}
const format = (s: number) =>
  `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

type BodyMetricRecord = {id:string;date:string;localDay:string;timeZone:string;kind:string;value:number;unit:string;normalizedValue?:number;normalizedUnit?:string};
type WorkoutFeedbackRecord = {id:string;sessionId:string;workoutId:string;exerciseId?:string|null;rating:string;friction?:string;notes?:string;date:string};
function WorkoutFeedbackRecorder({data,setData}:{data:Saved;setData:(data:Saved)=>void}) {
  const sessions:WorkoutSession[]=projectWorkoutHistory(data.workoutSessions || []).sessions;
  const [sessionId,setSessionId]=useState(sessions.at(-1)?.id || ''),[exerciseId,setExerciseId]=useState(''),[rating,setRating]=useState(''),[friction,setFriction]=useState(''),[notes,setNotes]=useState(''),[message,setMessage]=useState('');
  const saveLock=useRef(false),session=sessions.find(item=>item.id===sessionId);
  const choices=[...new Map((session?.performances || []).filter(p=>p.exerciseId).map(p=>[p.exerciseId!,p.exerciseName])).entries()];
  const feedback=projectWorkoutFeedback(data.workoutFeedback || [],sessions);
  const save=(event:FormEvent)=>{
    event.preventDefault();if(saveLock.current || !session) return;
    try {
      const record=validateWorkoutFeedback({id:crypto.randomUUID(),sessionId,workoutId:session.workoutId,exerciseId:exerciseId || null,rating,friction,notes:notes.trim(),date:new Date().toISOString()},sessions);
      saveLock.current=true;setData({...data,workoutFeedback:[...(data.workoutFeedback || []),record]});setNotes('');
      void trackProductEvent('feedback_submitted',{screen:'progress'});
      setMessage(rating==='Something hurt' ? 'Pain report added. No progression will be suggested for this workout. Seek appropriate professional evaluation for severe pain, new weakness, numbness or loss of coordination.' : 'Feedback added. Plan changes require a separate preview and your confirmation.');
      setTimeout(()=>{saveLock.current=false;},500);
    } catch(error) {setMessage(error instanceof Error ? error.message : 'Your feedback could not be added. Nothing changed.');}
  };
  return <section className="panel progress-records" aria-labelledby="workout-feedback-title">
    <h2 id="workout-feedback-title">How did your workout feel?</h2>
    {!sessions.length ? <p>Complete a workout to add feedback. Unfinished workouts do not count as completed.</p> : <form className="progress-record-form" onSubmit={save}>
      <label htmlFor="feedback-session">Recorded workout</label><select id="feedback-session" value={sessionId} onChange={event=>{setSessionId(event.target.value);setExerciseId('');}}><option value="" disabled>Choose a recorded workout</option>{[...sessions].reverse().map(item=><option key={item.id} value={item.id}>{item.workoutTitle} · {new Date(item.completedAt).toLocaleString()}</option>)}</select>
      <label htmlFor="feedback-exercise">Whole workout or a recorded exercise</label><select id="feedback-exercise" value={exerciseId} onChange={event=>setExerciseId(event.target.value)}><option value="">Whole workout</option>{choices.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select>
      {!choices.length && <p>These legacy records have no stable exercise identities. Whole-workout feedback is available; individual exercise continuity is not guessed.</p>}
      <label htmlFor="feedback-rating">How did that feel?</label><select id="feedback-rating" required value={rating} onChange={event=>setRating(event.target.value)}><option value="" disabled>Choose a rating</option>{WORKOUT_RATINGS.map(option=><option key={option}>{option}</option>)}</select>
      <label htmlFor="feedback-friction">What, if anything, made this workout harder to complete?</label><select id="feedback-friction" required value={friction} onChange={event=>setFriction(event.target.value)}><option value="" disabled>Choose one</option>{WORKOUT_FRICTION.map(option=><option key={option}>{option}</option>)}</select>
      <label htmlFor="feedback-notes">Notes · optional</label><textarea id="feedback-notes" maxLength={2000} value={notes} onChange={event=>setNotes(event.target.value)} />
      {!session?.workoutId && <p>This legacy record has no saved workout identity. It remains in history but cannot safely be rated or adapted.</p>}
      <button className="primary" disabled={!session?.workoutId || !rating || !friction} type="submit">Add workout feedback</button>
    </form>}
    {message && <p role="status">{message}</p>}
    {feedback.valid.slice(-5).reverse().map(record=><p key={record.id}>{new Date(record.date).toLocaleString()} · {sessions.find(item=>item.id===record.sessionId)?.workoutTitle} · {record.rating}{record.exerciseId ? ' · individual exercise' : ' · whole workout'}</p>)}
    {(feedback.review.length+(data.workoutFeedbackReview?.length || 0))>0 && <p>Uncertain legacy feedback is preserved for review, not used to suggest progression.</p>}
  </section>;
}
function BodyMetricRecorder({data,setData}:{data:Saved;setData:(data:Saved)=>void}) {
  const [kind,setKind]=useState("weight"),[unit,setUnit]=useState("kg"),[value,setValue]=useState(""),[message,setMessage]=useState("");
  const saveLock=useRef(false);
  let fieldError="";
  if(value.trim()) {try {normalizedMetric(Number(value),unit,kind);} catch(error) {fieldError=error instanceof Error ? error.message : "Review this value.";}}
  const weight=projectMetricHistory(data.weightHistory || []),measurements=projectMetricHistory(data.measurementHistory || []);
  const record=(event:FormEvent)=>{
    event.preventDefault();if(saveLock.current || !value.trim() || fieldError) return;
    try {
      const date=new Date().toISOString(),timeZone=Intl.DateTimeFormat().resolvedOptions().timeZone;
      const entry={id:crypto.randomUUID(),date,timeZone,localDay:localDayForTimestamp(date,timeZone),kind,value:Number(value),unit};
      const key=kind==='weight' ? 'weightHistory' : 'measurementHistory';
      const stored=data[key],prior=Array.isArray(stored) ? stored : stored==null ? [] : [stored];
      const next=appendMetricRecord(prior,entry);saveLock.current=true;
      setData({...data,[key]:next});setValue("");setMessage("Entry added. Your profile goals and nutrition targets are unchanged.");
      setTimeout(()=>{saveLock.current=false;},500);
    } catch(error) {setMessage(error instanceof Error ? error.message : "Could not add this entry. Your history is unchanged.");}
  };
  return <section className="panel progress-records" aria-labelledby="optional-metrics-title">
    <h2 id="optional-metrics-title">Weight & measurements · optional</h2>
    <p>Only record these if they’re useful to you. Measurements don’t estimate body fat or judge your progress.</p>
    <form className="progress-record-form" onSubmit={record}>
      <label htmlFor="metric-kind">What would you like to record?</label>
      <select id="metric-kind" value={kind} onChange={event=>{setKind(event.target.value);setUnit(event.target.value==='weight' ? 'kg' : 'cm');setValue("");setMessage("");}}><option value="weight">Weight</option>{MEASUREMENT_KINDS.map(area=><option key={area} value={area}>{area}</option>)}</select>
      <label htmlFor="metric-value">{kind==='weight' ? 'Weight' : `${kind} measurement`} ({unit})</label>
      <input id="metric-value" type="number" inputMode="decimal" step="any" value={value} aria-invalid={Boolean(fieldError)} aria-describedby="metric-error metric-help" onChange={event=>setValue(event.target.value)} required />
      <label htmlFor="metric-unit">Unit</label>
      <select id="metric-unit" value={unit} onChange={event=>{setUnit(event.target.value);setValue("");}}>{(kind==='weight' ? ['kg','lb'] : ['cm','in']).map(option=><option key={option} value={option}>{option}</option>)}</select>
      <p id="metric-help">Original values and units stay in your history. Recording does not change your calorie or macro targets.</p>
      <p id="metric-error" role="alert">{fieldError}</p>
      <button className="primary" disabled={!value.trim() || Boolean(fieldError)} type="submit">Record {kind}</button>
    </form>
    {message && <p role="status">{message}</p>}
    {[{title:'Weight history',projection:weight},{title:'Measurement history',projection:measurements}].map(group=><div key={group.title}>
      <h3>{group.title}</h3>{!group.projection.valid.length && <p>No data yet.</p>}
      <ul>{[...group.projection.valid].reverse().map(entry=><li key={entry.id}>{new Date(entry.date).toLocaleString()} · {entry.kind}: {entry.value} {entry.unit}</li>)}</ul>
      {group.projection.review.length>0 && <p>{group.projection.review.length} legacy entries are preserved but need review; no change or trend is inferred.</p>}
    </div>)}
  </section>;
}
function HydrationTracker({data,setData}:{data:Saved;setData:(data:Saved)=>void}) {
  const timeZone=Intl.DateTimeFormat().resolvedOptions().timeZone;
  const localDay=localDayForTimestamp(new Date().toISOString(),timeZone);
  const [unit,setUnit]=useState<"oz"|"ml">("oz"),[amount,setAmount]=useState("8"),[exerciseMinutes,setExerciseMinutes]=useState(String(data.hydrationTarget?.exerciseMinutes ?? 0)),[climate,setClimate]=useState<"typical"|"hot">(data.hydrationTarget?.climate ?? "typical"),[manualTarget,setManualTarget]=useState(data.hydrationTarget?.source==="clinician"?String(Math.round(hydrationDisplay(data.hydrationTarget.milliliters,unit))):""),[message,setMessage]=useState("");
  const saveLock=useRef(false),entries=data.hydrationEntries || [],medicalNotes=[data.mealPrefs?.health,data.mealPrefs?.clinicianNutritionGuidance,(data.mealPrefs?.medicalRestrictions||[]).join(" ")].filter(Boolean).join(" ");
  let estimate:{milliliters:number|null;source:string;needsClinicianTarget:boolean;exerciseMinutes:number;climate:string};
  try{estimate=calculateHydrationTarget({sex:data.sex,exerciseMinutes:Number(exerciseMinutes||0),climate,clinicianTarget:manualTarget||undefined,clinicianUnit:unit,medicalNotes});}
  catch{estimate={milliliters:null,source:"invalid",needsClinicianTarget:false,exerciseMinutes:0,climate};}
  const target=data.hydrationTarget?.milliliters ?? null,day=projectHydrationDay(entries,target,localDay),displayConsumed=hydrationDisplay(day.consumed,unit),displayTarget=target?hydrationDisplay(target,unit):null;
  const saveTarget=()=>{
    if(!estimate.milliliters){setMessage(estimate.needsClinicianTarget?"Your saved health information may require an individualized fluid target. Enter the daily amount your clinician provided.":"Review the calculator values before saving.");return;}
    const source=estimate.source==="clinician"?"clinician":"flow-estimate";
    setData({...data,hydrationTarget:{milliliters:estimate.milliliters,source,exerciseMinutes:Number(exerciseMinutes||0),climate,updatedAt:new Date().toISOString()}});
    setMessage(source==="clinician"?"Your clinician-provided daily target is saved.":"Your Flow starting estimate is saved. Adjust it anytime.");
  };
  const logWater=(milliliters?:number)=>{
    if(saveLock.current)return;
    try{
      const value=milliliters??millilitersFrom(Number(amount),unit),date=new Date().toISOString();
      const entry=validateHydrationEntry({id:newPrivateId("water"),date,localDay,timeZone,milliliters:value});
      saveLock.current=true;setData({...data,hydrationEntries:[...entries,entry]});setMessage(`${hydrationDisplay(entry.milliliters,unit).toFixed(unit==="oz"?1:0)} ${unit} added.`);setTimeout(()=>{saveLock.current=false;},400);
    }catch(error){setMessage(error instanceof Error?error.message:"Review the amount before adding water.");}
  };
  return <section className="panel hydration-tracker" aria-labelledby="hydration-title">
    <div className="hydration-heading"><div><span>HYDRATION</span><h2 id="hydration-title">Water calculator & tracker</h2><p>Build a steady habit without forcing a one-size-fits-all number.</p></div><div className="unit-toggle" role="group" aria-label="Hydration unit"><button aria-pressed={unit==="oz"} className={unit==="oz"?"selected":""} onClick={()=>{if(unit!=="oz"&&manualTarget)setManualTarget(String(Math.round(hydrationDisplay(millilitersFrom(Number(manualTarget),unit),"oz"))));setUnit("oz");}}>OZ</button><button aria-pressed={unit==="ml"} className={unit==="ml"?"selected":""} onClick={()=>{if(unit!=="ml"&&manualTarget)setManualTarget(String(Math.round(millilitersFrom(Number(manualTarget),unit))));setUnit("ml");}}>ML</button></div></div>
    <div className="hydration-summary" aria-live="polite"><div className="hydration-ring" style={{"--hydration":`${day.percent||0}%`} as CSSProperties}><b>{Math.round(displayConsumed)}</b><small>{unit} TODAY</small></div><div><strong>{displayTarget?`${Math.round(displayConsumed)} of ${Math.round(displayTarget)} ${unit}`:`${Math.round(displayConsumed)} ${unit} logged`}</strong><p>{day.remaining!==null&&day.remaining>0?`${Math.round(hydrationDisplay(day.remaining,unit))} ${unit} remaining in your saved target.`:displayTarget&&day.remaining===0?"Saved target reached. More is not automatically better.":"Set a starting target or enter guidance from your clinician."}</p><div className="hydration-bar"><i style={{width:`${day.percent||0}%`}} /></div></div></div>
    <div className="hydration-actions"><div><h3>Add water</h3><div className="quick-water">{[8,12,16,24].map(ounces=><button key={ounces} onClick={()=>logWater(millilitersFrom(ounces,"oz"))}>+ {unit==="oz"?`${ounces} oz`:`${Math.round(millilitersFrom(ounces,"oz"))} mL`}</button>)}</div><label htmlFor="water-amount">Custom amount ({unit})</label><div className="hydration-custom"><input id="water-amount" inputMode="decimal" type="number" min="1" max={unit==="oz"?67:2000} value={amount} onChange={event=>setAmount(event.target.value)} /><button className="primary" onClick={()=>logWater()}>Add water</button></div></div>
      <details><summary>Calculate or change my target</summary><p>Flow starts with adult beverage-intake reference values, then applies only the activity and heat choices you enter. Food also supplies water, so this is not your total-water requirement.</p><label htmlFor="hydration-exercise">Exercise minutes expected today</label><input id="hydration-exercise" type="number" min="0" max="600" value={exerciseMinutes} onChange={event=>setExerciseMinutes(event.target.value)} /><label htmlFor="hydration-climate">Conditions</label><select id="hydration-climate" value={climate} onChange={event=>setClimate(event.target.value as "typical"|"hot")}><option value="typical">Typical / climate controlled</option><option value="hot">Hot weather or heavy sweating</option></select><label htmlFor="hydration-manual">Clinician-provided daily fluid target · optional ({unit})</label><input id="hydration-manual" type="number" min={unit==="oz"?17:500} max={unit==="oz"?203:6000} value={manualTarget} onChange={event=>setManualTarget(event.target.value)} />{estimate.milliliters?<p><b>Starting target: {Math.round(hydrationDisplay(estimate.milliliters,unit))} {unit}/day</b></p>:<p role="status">An automatic estimate is paused because your saved information may need individualized fluid guidance.</p>}<button className="secondary" disabled={!estimate.milliliters} onClick={saveTarget}>Save daily target</button></details>
    </div>
    {message&&<p role="status" className="notice">{message}</p>}
    {!!day.valid.length&&<details className="hydration-history"><summary>Today’s water log ({day.valid.length})</summary>{[...day.valid].reverse().map(entry=><div key={entry.id}><span>{new Date(entry.date).toLocaleTimeString([],{hour:"numeric",minute:"2-digit"})} · {hydrationDisplay(entry.milliliters,unit).toFixed(unit==="oz"?1:0)} {unit}</span><button aria-label={`Remove water logged at ${new Date(entry.date).toLocaleTimeString()}`} onClick={()=>setData({...data,hydrationEntries:entries.filter(item=>item.id!==entry.id)})}>Remove</button></div>)}</details>}
    <p className="hydration-guidance">Reference values describe total water from beverages and food and are not exact personal requirements. Needs vary with activity, heat, pregnancy, illness, and medications. Do not override a prescribed fluid restriction. During exercise, avoid forcing excessive water; seek urgent help for confusion, fainting, severe weakness, or other signs of heat illness.</p>
  </section>;
}
function Progress({
  data,
  setData,
}: {
  data: Saved;
  setData: (d: Saved) => void;
}) {
  const orderedCheckins=[...data.checkins].sort((a,b)=>Date.parse(a.date)-Date.parse(b.date));
  const [score, setScore] = useState(orderedCheckins.at(-1)?.score ?? 5),
    [energy, setEnergy] = useState(orderedCheckins.at(-1)?.energy ?? 5),
    [saving, setSaving] = useState(false),
    [message, setMessage] = useState("");
  const [extraRatings,setExtraRatings]=useState(false),[feelings,setFeelings]=useState({strength:5,balance:5,mobility:5,difficulty:5}),[notes,setNotes]=useState("");
  const weekly=weeklyFlowReview(data,Date.now(),Intl.DateTimeFormat().resolvedOptions().timeZone);
  const outdoor=projectOutdoorProgress(data.runs || [],Date.now(),Intl.DateTimeFormat().resolvedOptions().timeZone);
  const stats = workoutStats(data),totalActiveSeconds=stats.sessions.reduce((sum,item)=>sum+item.activeSeconds,0)+outdoor.activeSeconds,
    performances = stats.sessions
      .flatMap((session) => session.performances || [])
      .filter((item) => item.reps > 0);
  const checkinSaveLock = useRef(false);
  const history = projectWorkoutHistory(data.workoutSessions || []);
  const improved = history.improvements
    .filter((item) => item.last > item.first)
    .sort((a, b) => b.last - b.first - (a.last - a.first))[0];
  const sideTotals = {
    left: performances
      .filter((item) => /left/i.test(item.side || ""))
      .reduce((sum, item) => sum + item.reps, 0),
    right: performances
      .filter((item) => /right/i.test(item.side || ""))
      .reduce((sum, item) => sum + item.reps, 0),
  };
  const save = () => {
    if (saving || checkinSaveLock.current) return;
    const timeZone=Intl.DateTimeFormat().resolvedOptions().timeZone;
    const now = new Date().toISOString();
    const localDay=localDayForTimestamp(now,timeZone);
    if (data.checkins.some(record=>{try{return checkinRecordDay(record,timeZone)===localDay;}catch{return false;}})) {
      setMessage(
        "Today’s check-in is already saved. Come back tomorrow for the next one.",
      );
      return;
    }
    let record;
    try {record=validateNewCheckin({id:crypto.randomUUID(),date:now,localDay,timeZone,score,energy,notes:notes.trim(),...(extraRatings ? feelings : {})});}
    catch {setMessage("Choose whole-number ratings from 1 to 10 before saving.");return;}
    checkinSaveLock.current=true;
    setSaving(true);
    setData({
      ...data,
      happiness: score,
      checkins: [...data.checkins, record],
    });
    void trackProductEvent('checkin_completed',{screen:'progress'});
    setMessage("Check-in added. Account sync will confirm your save.");
    setTimeout(() => {checkinSaveLock.current=false;setSaving(false);}, 500);
  };
  return (
    <div className="page progress-page">
      <Header
        eyebrow="YOUR PROGRESS"
        title="Notice every kind of stronger"
        sub="No scales required. Track what matters to you."
      />
      <section className="metric-grid">
        <div>
          <span>✓</span>
          <small>RECORDED ACTIVITIES</small>
          <b>{stats.completed+outdoor.activities}</b>
          <em>
            {stats.thisWeek+outdoor.weekActivities
              ? `${stats.thisWeek+outdoor.weekActivities} this week`
              : "No recorded activity yet"}
          </em>
        </div>
        <div>
          <span>◷</span>
          <small>TOTAL MINUTES</small>
          <b>{Math.round(totalActiveSeconds/60)}</b>
          <em>Actual active time</em>
        </div>
        <div>
          <span>↗</span>
          <small>REP IMPROVEMENT</small>
          <b>
            {improved
              ? `+${Math.round(((improved.last - improved.first) / improved.first) * 100)}%`
              : "No data yet"}
          </b>
          <em>
            {improved
              ? `${improved.name}${improved.side ? ` · ${improved.side}` : ""}`
              : "Record this exercise in two separate workouts"}
          </em>
        </div>
        <div>
          <span>♡</span>
          <small>BODY HAPPINESS</small>
          <b>
            {orderedCheckins.length
              ? `${orderedCheckins.at(-1)!.score}/10`
              : "No data yet"}
          </b>
          <em>
            {data.checkins.length > 1
              ? "Compared with your prior check-in"
              : "Add your first check-in"}
          </em>
        </div>
      </section>
      <section className="panel progress-records" aria-labelledby="weekly-flow-review-title">
        <h2 id="weekly-flow-review-title">Your Weekly Flow Review</h2>
        <p>{weekly.start} through {weekly.today} · your device’s local time zone</p>
        <p>{weekly.workouts} completed workouts and {outdoor.weekActivities} GPS activities{weekly.weeklyGoal ? ` · ${weekly.workouts+outdoor.weekActivities} of your ${weekly.weeklyGoal} weekly movement goal` : ''} · {new Set([...weekly.trainingDayKeys,...outdoor.weekTrainingDayKeys]).size} training days · {(weekly.activeSeconds+outdoor.weekActiveSeconds).toFixed(1)} actual active seconds.</p>
        <p>{weekly.checkins ? `${weekly.checkins} check-ins · average body happiness ${weekly.happiness!.toFixed(1)}/10 · energy ${weekly.energy!.toFixed(1)}/10.` : 'No check-ins this week yet.'}</p>
        <p>This is a record of what happened—not a judgment or an automatic change to your plan.</p>
        {orderedCheckins.filter(entry=>typeof entry.notes==='string' && entry.notes.trim() && localDayForTimestamp(entry.date,Intl.DateTimeFormat().resolvedOptions().timeZone)>=weekly.start).map((entry,index)=><p key={entry.id || `${entry.date}-${index}`}>{new Date(entry.date).toLocaleDateString()}: {entry.notes}</p>)}
      </section>
      <HydrationTracker data={data} setData={setData} />
      <BodyMetricRecorder data={data} setData={setData} />
      <WorkoutFeedbackRecorder data={data} setData={setData} />
      <section className="panel" aria-labelledby="workout-history-title">
        <h2 id="workout-history-title">Workout history</h2>
        {data.partialWorkout && <p>Unfinished: {data.partialWorkout.workoutTitle} · {Math.floor(data.partialWorkout.activeSeconds)} active seconds. Resume from My Plan; this draft does not count as completed.</p>}
        {history.sessions.length === 0 && <p>No completed workouts yet.</p>}
        {[...stats.sessions].reverse().map(session => <details key={session.id}>
          <summary>{session.workoutTitle} · {new Date(session.completedAt).toLocaleString()} · {Math.floor(session.activeSeconds)} active seconds</summary>
          <ul>{session.performances.map((performance, index) => <li key={index}>{performance.exerciseName}{performance.side ? ` · ${performance.side}` : ""} — Set {performance.setNumber}: {performance.seconds !== undefined ? `${performance.seconds} seconds` : `${performance.reps} reps`}</li>)}</ul>
        </details>)}
        {(history.review.length + (data.workoutHistoryReview?.length || 0)) > 0 && <p role="status">{history.review.length + (data.workoutHistoryReview?.length || 0)} saved records need review because completion, dates, or actual elapsed time cannot be verified. They are preserved and excluded from statistics.</p>}
        {(data.checkinHistoryReview?.length || 0) > 0 && <p role="status">{data.checkinHistoryReview!.length} check-in records are preserved for review and excluded from charts.</p>}
      </section>
      <div className="grid-2 progress-grid">
        <section className="panel chart">
          <h3>Body happiness</h3>
          <p>Your feelings over the last five recorded check-ins</p>
          {!orderedCheckins.length && <p>No check-ins yet.</p>}
          <div className="bars">
            {orderedCheckins.slice(-5).map((x, i) => (
              <div key={i}>
                <i style={{ height: `${x.score * 10}%` }} />
                <b>{x.score}</b>
                <small>
                  {new Date(x.date).toLocaleDateString(undefined, {
                    month: "short",
                    day: "numeric",
                  })}
                </small>
              </div>
            ))}
          </div>
        </section>
        <section className="panel checkin">
          <span>QUICK CHECK-IN</span>
          <h3>How are you feeling today?</h3>
          <label htmlFor="body-happiness-score">
            Body happiness <b>{score}/10</b>
          </label>
          <input
            id="body-happiness-score"
            aria-describedby="body-happiness-range"
            type="range"
            min="1"
            max="10"
            value={score}
            onChange={(e) => setScore(+e.target.value)}
          />
          <small id="body-happiness-range">
            1 means very uncomfortable; 10 means very happy in your body.
          </small>
          <label htmlFor="energy-score">
            Energy <b>{energy}/10</b>
          </label>
          <input
            id="energy-score"
            aria-describedby="energy-range"
            type="range"
            min="1"
            max="10"
            value={energy}
            onChange={(e) => setEnergy(+e.target.value)}
          />
          <small id="energy-range">
            1 means very low energy; 10 means very energized.
          </small>
          <label><input type="checkbox" checked={extraRatings} onChange={event=>setExtraRatings(event.target.checked)} /> Include strength, balance, mobility & workout difficulty</label>
          {extraRatings && (['strength','balance','mobility','difficulty'] as const).map(key=><div key={key}>
            <label htmlFor={`checkin-${key}`}>{key} <b>{feelings[key]}/10</b></label>
            <input id={`checkin-${key}`} type="range" min="1" max="10" step="1" value={feelings[key]} aria-describedby={`checkin-${key}-range`} onChange={event=>setFeelings({...feelings,[key]:Number(event.target.value)})} />
            <small id={`checkin-${key}-range`}>{key==='difficulty' ? '1 means very easy; 10 means very difficult.' : `1 means very low ${key}; 10 means very high ${key}.`}</small>
          </div>)}
          <label htmlFor="checkin-notes">Notes · optional</label>
          <textarea id="checkin-notes" maxLength={2000} value={notes} onChange={event=>setNotes(event.target.value)} />
          {message && <p role="status">{message}</p>}
          <button className="primary" disabled={saving} onClick={save}>
            Save check-in
          </button>
        </section>
      </div>
      <section className="panel chart progress-records" aria-labelledby="energy-history-title">
        <h3 id="energy-history-title">Energy over time</h3>
        {!orderedCheckins.length && <p>No check-ins yet.</p>}
        <div className="bars">{orderedCheckins.slice(-5).map((entry,index)=><div key={entry.id || `${entry.date}-${index}`}><i style={{height:`${entry.energy*10}%`}} /><b>{entry.energy}/10</b><small>{new Date(entry.date).toLocaleDateString()}</small></div>)}</div>
        <h3>Check-in history</h3>
        {[...orderedCheckins].reverse().map((entry,index)=><details key={entry.id || `${entry.date}-${index}`}>
          <summary>{new Date(entry.date).toLocaleString()} · Body happiness {entry.score}/10 · Energy {entry.energy}/10</summary>
          {(['strength','balance','mobility','difficulty'] as const).map(key=><p key={key}>{key}: {Number.isInteger(entry[key]) && entry[key]!>=1 && entry[key]!<=10 ? `${entry[key]}/10` : 'Not recorded'}</p>)}
          {typeof entry.notes==='string' && entry.notes.trim() && <p>{entry.notes}</p>}
        </details>)}
      </section>
      {outdoor.valid.length > 0 && (
        <section className="panel run-history">
          <div>
            <span>OUTDOOR ACTIVITY HISTORY</span>
            <h3>Your outdoor flow</h3>
            <p>
              GPS-tracked runs, jogs, walks, and bike rides saved to this
              profile.
            </p>
          </div>
          <div>
            {[...outdoor.valid]
              .reverse()
              .slice(0, 6)
              .map((run) => {
                const miles = run.distanceMeters / 1609.344;
                return (
                  <article key={run.id}>
                    <div>
                      <b>
                        {run.activity || "Run"} ·{" "}
                        {new Date(run.date).toLocaleDateString(undefined, {
                          month: "short",
                          day: "numeric",
                        })}
                      </b>
                      <small>{format(run.durationSeconds)}</small>
                    </div>
                    <strong>{miles.toFixed(2)} mi</strong>
                    <span>
                      {(run.averageSpeedMps * 2.236936).toFixed(1)} mph avg ·{" "}
                      {run.route?.length || 0} map points · {run.status === "completed" ? "completed" : "unfinished—verified activity counted"}
                    </span>
                  </article>
                );
              })}
          </div>
        </section>
      )}
      {outdoor.review.length>0&&<p role="status">{outdoor.review.length} outdoor record{outdoor.review.length===1?'':'s'} could not be verified and are preserved for review, not counted.</p>}
      {isOwnerProfile(data) && (
        <section className="panel balance-detail">
          <div>
            <h3>Your side-specific progress</h3>
            <p>
              {explicitAsymmetry(data)
                ? "Calculated only from your recorded side-specific repetitions."
                : "No private side adjustment is enabled."}
            </p>
          </div>
          <div>
            {sideTotals.left > 0 && sideTotals.right > 0 ? (
              <>
                <span>
                  LEFT SIDE{" "}
                  <i>
                    <u
                      style={{
                        width: `${Math.round((sideTotals.left / Math.max(sideTotals.left, sideTotals.right)) * 100)}%`,
                      }}
                    />
                  </i>
                  <b>{sideTotals.left} recorded reps</b>
                </span>
                <span>
                  RIGHT SIDE{" "}
                  <i>
                    <u
                      style={{
                        width: `${Math.round((sideTotals.right / Math.max(sideTotals.left, sideTotals.right)) * 100)}%`,
                      }}
                    />
                  </i>
                  <b>{sideTotals.right} recorded reps</b>
                </span>
              </>
            ) : (
              <p>No comparable left/right performance data yet.</p>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
const foodGroups = [
  {
    name: "Proteins",
    icon: "◉",
    foods: [
      "Chicken",
      "Turkey",
      "Ground beef",
      "Steak",
      "Pork",
      "Ham",
      "Bacon",
      "Chicken thighs",
      "Lean ground turkey",
      "Lamb",
      "Bison",
      "Beef roast",
      "Pork tenderloin",
      "Eggs",
      "Salmon",
      "Tuna",
      "Shrimp",
      "White fish",
      "Cod",
      "Tilapia",
      "Sardines",
      "Crab",
      "Scallops",
      "Tofu",
      "Tempeh",
      "Seitan",
      "Edamame",
      "TVP",
      "Soy curls",
      "Plant-based chicken",
      "Plant-based ground",
      "Black beans",
      "Kidney beans",
      "White beans",
      "Split peas",
      "Green peas",
      "Hemp hearts",
      "Nutritional yeast",
      "Beans",
      "Lentils",
      "Chickpeas",
      "Greek yogurt",
    ],
  },
  {
    name: "Vegetables",
    icon: "♧",
    foods: [
      "Broccoli",
      "Carrots",
      "Spinach",
      "Peppers",
      "Green beans",
      "Cucumber",
      "Tomatoes",
      "Sweet potato",
      "Corn",
      "Peas",
      "Mushrooms",
      "Zucchini",
      "Cauliflower",
      "Asparagus",
      "Onions",
      "Avocado",
      "Lettuce",
      "Cabbage",
      "Kale",
      "Brussels sprouts",
      "Collard greens",
      "Okra",
      "Eggplant",
      "Beets",
      "Radishes",
      "Celery",
      "Snap peas",
      "Butternut squash",
      "Spaghetti squash",
      "Artichokes",
      "Bok choy",
      "Turnip greens",
    ],
  },
  {
    name: "Fruit",
    icon: "●",
    foods: [
      "Strawberries",
      "Blueberries",
      "Raspberries",
      "Banana",
      "Apple",
      "Orange",
      "Grapes",
      "Mango",
      "Pineapple",
      "Peaches",
      "Pears",
      "Watermelon",
      "Kiwi",
      "Cherries",
      "Lemon",
      "Dried fruit",
      "Blackberries",
      "Cantaloupe",
      "Honeydew",
      "Plums",
      "Apricots",
      "Pomegranate",
      "Papaya",
      "Guava",
      "Dates",
      "Figs",
      "Cranberries",
      "Passion fruit",
    ],
  },
  {
    name: "Grains & starches",
    icon: "⌁",
    foods: [
      "White rice",
      "Brown rice",
      "Pasta",
      "Oats",
      "White potatoes",
      "Sweet potatoes",
      "White bread",
      "Whole-grain bread",
      "Quinoa",
      "Tortillas",
      "Cereal",
      "Bagels",
      "Couscous",
      "Noodles",
      "Crackers",
      "Granola",
      "Barley",
      "Farro",
      "Millet",
      "Polenta",
      "Cornbread",
      "English muffins",
      "Pita bread",
      "Sourdough",
      "Wild rice",
      "Jasmine rice",
      "Basmati rice",
      "Rice noodles",
      "Buckwheat",
      "Plantains",
    ],
  },
  {
    name: "Dairy & alternatives",
    icon: "◇",
    foods: [
      "Milk",
      "Cheddar",
      "Mozzarella",
      "Cream cheese",
      "Cottage cheese",
      "Greek yogurt",
      "Regular yogurt",
      "Butter",
      "Sour cream",
      "Almond milk",
      "Oat milk",
      "Soy milk",
      "Dairy-free cheese",
      "Coconut milk",
      "Cashew milk",
      "Pea-protein milk",
      "Coconut yogurt",
      "Almond yogurt",
      "Soy yogurt",
      "Cashew cheese",
      "Vegan butter",
    ],
  },
  {
    name: "Flavors & sauces",
    icon: "✦",
    foods: [
      "Garlic",
      "Ranch",
      "Barbecue",
      "Teriyaki",
      "Hot sauce",
      "Salsa",
      "Pesto",
      "Marinara",
      "Soy sauce",
      "Honey mustard",
      "Buffalo",
      "Curry",
      "Lemon herb",
      "Cheesy",
      "Sweet & savory",
      "Plain & simple",
      "Chimichurri",
      "Tahini",
      "Gochujang",
      "Miso",
      "Peanut sauce",
      "Vegan ranch",
      "Dairy-free pesto",
      "Coconut curry",
      "Jerk seasoning",
      "Cajun seasoning",
      "Creole seasoning",
      "Adobo",
      "Taco seasoning",
      "Garlic herb",
      "Lemon pepper",
      "Maple mustard",
    ],
  },
  {
    name: "Cuisines",
    icon: "◎",
    foods: [
      "American",
      "Italian",
      "Mexican",
      "Chinese-inspired",
      "Japanese-inspired",
      "Thai-inspired",
      "Indian-inspired",
      "Mediterranean",
      "Middle Eastern",
      "Southern",
      "Caribbean",
      "Breakfast foods",
      "Sandwiches",
      "Soups",
      "Salads",
      "Bowls",
      "West African-inspired",
      "Ethiopian-inspired",
      "Korean-inspired",
      "Vietnamese-inspired",
      "Filipino-inspired",
      "Greek-inspired",
      "Spanish-inspired",
      "Brazilian-inspired",
      "Cajun & Creole",
      "Tex-Mex",
      "Comfort food",
      "Street-food inspired",
      "One-pot meals",
      "Slow-cooker meals",
    ],
  },
  {
    name: "Textures",
    icon: "≈",
    foods: [
      "Crispy",
      "Crunchy",
      "Creamy",
      "Smooth",
      "Chewy",
      "Soft",
      "Roasted",
      "Grilled",
      "Raw vegetables",
      "Mixed textures",
      "Foods kept separate",
      "Saucy foods",
      "Cold meals",
      "Hot meals",
      "Smoky",
      "Tangy",
      "Spicy",
      "Mild",
      "Juicy",
      "Tender",
      "Flaky",
      "Firm",
      "Air-fried",
      "Baked",
      "Stewed",
      "Charred",
    ],
  },
  {
    name: "Snacks & treats",
    icon: "♡",
    foods: [
      "Popcorn",
      "Pretzels",
      "Chips",
      "Nuts",
      "Trail mix",
      "Protein bars",
      "Fruit snacks",
      "Chocolate",
      "Cookies",
      "Ice cream",
      "Pudding",
      "Hummus",
      "Cheese & crackers",
      "Smoothies",
      "Roasted chickpeas",
      "Edamame snack packs",
      "Nut-butter toast",
      "Chia pudding",
      "Dairy-free yogurt",
      "Vegetables & guacamole",
      "Vegan protein bars",
      "Beef jerky",
      "Turkey bites",
      "Hard-boiled eggs",
      "Cheese sticks",
      "Fresh fruit cups",
      "Apple & nut butter",
      "Greek yogurt cups",
      "Cottage cheese cups",
      "Tuna snack kits",
      "Salmon snack packs",
      "Olives",
      "Rice cakes",
      "Energy bites",
      "Frozen fruit pops",
      "Homemade trail mix",
    ],
  },
];
type DietPattern = NonNullable<MealPrefs["dietPattern"]>;
const dietPatterns: { name: DietPattern; icon: string; description: string }[] =
  [
    {
      name: "Omnivore",
      icon: "◌",
      description: "A little of everything—the plate has no cliques.",
    },
    {
      name: "Flexitarian",
      icon: "◌",
      description: "Mostly plants, with flexible room for animal foods.",
    },
    {
      name: "Carnivore",
      icon: "◉",
      description:
        "Animal foods lead the parade. Vegetables may wave from afar.",
    },
    {
      name: "Carnivore + fruit",
      icon: "◉",
      description:
        "Animal foods take center stage, with fruit invited to the cookout.",
    },
    {
      name: "Vegetarian",
      icon: "♧",
      description: "Plants, eggs, and dairy—no meat invited to dinner.",
    },
    {
      name: "Lacto-vegetarian",
      icon: "♧",
      description: "Plants and dairy, with meat and eggs off the guest list.",
    },
    {
      name: "Ovo-vegetarian",
      icon: "♧",
      description: "Plants and eggs team up; dairy and meat sit this one out.",
    },
    {
      name: "Lacto-ovo vegetarian",
      icon: "♧",
      description: "Plants, dairy, and eggs make a classic trio.",
    },
    {
      name: "Vegan",
      icon: "❀",
      description:
        "Powered entirely by plants. The beans are feeling important.",
    },
    {
      name: "Whole-food plant-based",
      icon: "❀",
      description:
        "Plants take center stage, especially minimally processed ones.",
    },
    {
      name: "Pescatarian",
      icon: "≈",
      description: "Vegetarian-ish, but seafood still has a reservation.",
    },
    {
      name: "Mediterranean",
      icon: "☼",
      description: "Produce, grains, beans, olive oil, and flexible proteins.",
    },
    {
      name: "Paleo",
      icon: "◒",
      description: "Whole foods lead, while grains and most dairy step aside.",
    },
    {
      name: "Keto",
      icon: "◇",
      description:
        "Very low carbohydrate—with safety and sustainability in view.",
    },
    {
      name: "Low-carbohydrate",
      icon: "◇",
      description: "Fewer carbs without making the menu a math punishment.",
    },
    {
      name: "High-protein",
      icon: "△",
      description:
        "Protein gets priority, but the rest of the plate still matters.",
    },
    {
      name: "Balanced",
      icon: "○",
      description: "A practical mix of protein, produce, and satisfying carbs.",
    },
    {
      name: "Custom",
      icon: "✎",
      description:
        "Your rules, your culture, your kitchen—tell Flow the details.",
    },
  ];
const religiousRuleOptions = [
  "Halal",
  "Kosher",
  "Hindu vegetarian",
  "No beef",
  "No pork",
  "No alcohol",
];
const medicalRestrictionOptions = [
  "Gluten-free",
  "Dairy-free",
  "Lactose-free",
  "Egg-free",
  "Soy-free",
  "Nut-free",
  "Peanut-free",
  "Shellfish-free",
  "Fish-free",
  "Sesame-free",
  "Low-FODMAP",
  "Low-sodium",
  "Renal restrictions",
  "Diabetes-aware",
  "Texture-modified diet",
];
const trendingRecipeCategories = [
  "Trending for you",
  "Hot-honey sweet-potato beef bowls",
  "Taco and burger bowls",
  "High-protein buffalo chicken mac and cheese",
  "High-protein spicy beef mac and cheese",
  "Baked-feta pasta",
  "Marry Me chicken pasta",
  "Lasagna soup",
  "Dumpling lasagna",
  "Rice-paper dumplings",
  "Pizza beans",
  "Dense bean salads",
  "Grinder sandwiches and salads",
  "Cucumber salads",
  "Salmon and tuna rice bowls",
  "Cottage-cheese wraps and flatbreads",
  "Protein bagels",
  "High-protein breakfast bowls",
  "Overnight oats",
  "Baked oats",
  "Egg flights",
  "Air-fryer pasta chips",
  "Crispy smashed potatoes",
  "Birria-inspired tacos and bowls",
  "Ramen upgrades",
  "One-pot creamy pasta",
  "Sheet-pan meals",
  "Chopped sandwiches",
  "Chicken Caesar wraps",
  "Meal-prep burritos",
  "Loaded baked potatoes",
  "Dubai chocolate desserts",
  "Ninja Creami protein desserts",
  "High-protein puddings and cheesecakes",
  "Viral mocktails and flavored hydration",
];
const animalMeats = new Set([
  "Chicken",
  "Turkey",
  "Ground beef",
  "Steak",
  "Pork",
  "Ham",
  "Bacon",
  "Chicken thighs",
  "Lean ground turkey",
  "Lamb",
  "Bison",
  "Beef roast",
  "Pork tenderloin",
]);
const seafood = new Set([
  "Salmon",
  "Tuna",
  "Shrimp",
  "White fish",
  "Cod",
  "Tilapia",
  "Sardines",
  "Crab",
  "Scallops",
]);
const eggsDairy = new Set([
  "Eggs",
  "Greek yogurt",
  "Milk",
  "Cheddar",
  "Mozzarella",
  "Cream cheese",
  "Cottage cheese",
  "Regular yogurt",
  "Butter",
  "Sour cream",
  "Ice cream",
  "Pudding",
  "Hard-boiled eggs",
  "Cheese sticks",
  "Greek yogurt cups",
  "Cottage cheese cups",
]);
const veganProteins = new Set([
  "Tofu",
  "Tempeh",
  "Seitan",
  "Edamame",
  "TVP",
  "Soy curls",
  "Plant-based chicken",
  "Plant-based ground",
  "Black beans",
  "Kidney beans",
  "White beans",
  "Split peas",
  "Green peas",
  "Hemp hearts",
  "Nutritional yeast",
  "Beans",
  "Lentils",
  "Chickpeas",
]);
const plantDairy = new Set([
  "Almond milk",
  "Oat milk",
  "Soy milk",
  "Dairy-free cheese",
  "Coconut milk",
  "Cashew milk",
  "Pea-protein milk",
  "Coconut yogurt",
  "Almond yogurt",
  "Soy yogurt",
  "Cashew cheese",
  "Vegan butter",
]);
const veganSnacks = new Set([
  "Popcorn",
  "Pretzels",
  "Chips",
  "Nuts",
  "Trail mix",
  "Fruit snacks",
  "Hummus",
  "Smoothies",
  "Roasted chickpeas",
  "Edamame snack packs",
  "Nut-butter toast",
  "Chia pudding",
  "Dairy-free yogurt",
  "Vegetables & guacamole",
  "Vegan protein bars",
  "Fresh fruit cups",
  "Apple & nut butter",
  "Olives",
  "Rice cakes",
  "Energy bites",
  "Frozen fruit pops",
  "Homemade trail mix",
]);
const meatSnacks = new Set(["Beef jerky", "Turkey bites"]);
const seafoodSnacks = new Set(["Tuna snack kits", "Salmon snack packs"]);
const veganFlavors = new Set([
  "Garlic",
  "Barbecue",
  "Teriyaki",
  "Hot sauce",
  "Salsa",
  "Marinara",
  "Soy sauce",
  "Buffalo",
  "Curry",
  "Lemon herb",
  "Sweet & savory",
  "Plain & simple",
  "Chimichurri",
  "Tahini",
  "Gochujang",
  "Miso",
  "Peanut sauce",
  "Vegan ranch",
  "Dairy-free pesto",
  "Coconut curry",
  "Jerk seasoning",
  "Cajun seasoning",
  "Creole seasoning",
  "Adobo",
  "Taco seasoning",
  "Garlic herb",
  "Lemon pepper",
  "Maple mustard",
]);
const foodAllowed = (
  pattern: DietPattern | undefined,
  group: string,
  food: string,
) => {
  if (
    !pattern ||
    [
      "Omnivore",
      "Flexitarian",
      "Mediterranean",
      "Low-carbohydrate",
      "High-protein",
      "Balanced",
      "Custom",
    ].includes(pattern)
  )
    return true;
  if (["Cuisines", "Textures"].includes(group)) return true;
  if (["Carnivore", "Carnivore + fruit"].includes(pattern)) {
    if (pattern === "Carnivore + fruit" && group === "Fruit") return true;
    return group === "Flavors & sauces"
      ? [
          "Plain & simple",
          "Cajun seasoning",
          "Creole seasoning",
          "Adobo",
          "Garlic herb",
          "Lemon pepper",
        ].includes(food)
      : animalMeats.has(food) ||
          seafood.has(food) ||
          eggsDairy.has(food) ||
          meatSnacks.has(food) ||
          seafoodSnacks.has(food);
  }
  if (["Vegan", "Whole-food plant-based"].includes(pattern))
    return (
      !animalMeats.has(food) &&
      !seafood.has(food) &&
      !eggsDairy.has(food) &&
      (group !== "Proteins" || veganProteins.has(food)) &&
      (group !== "Dairy & alternatives" || plantDairy.has(food)) &&
      (group !== "Snacks & treats" || veganSnacks.has(food)) &&
      (group !== "Flavors & sauces" || veganFlavors.has(food))
    );
  if (["Vegetarian", "Lacto-ovo vegetarian"].includes(pattern))
    return (
      !animalMeats.has(food) &&
      !seafood.has(food) &&
      !meatSnacks.has(food) &&
      !seafoodSnacks.has(food)
    );
  if (pattern === "Lacto-vegetarian")
    return (
      !animalMeats.has(food) &&
      !seafood.has(food) &&
      !meatSnacks.has(food) &&
      !seafoodSnacks.has(food) &&
      !/egg/i.test(food)
    );
  if (pattern === "Ovo-vegetarian")
    return (
      !animalMeats.has(food) &&
      !seafood.has(food) &&
      !meatSnacks.has(food) &&
      !seafoodSnacks.has(food) &&
      (!eggsDairy.has(food) || /egg/i.test(food))
    );
  if (pattern === "Paleo")
    return !/rice|bread|pasta|oat|quinoa|bean|lentil|chickpea|dairy|milk|cheese|yogurt/i.test(
      food,
    );
  if (pattern === "Keto")
    return !/rice|bread|pasta|oat|quinoa|potato|fruit snack/i.test(food);
  return !animalMeats.has(food) && !meatSnacks.has(food);
};
const compatibleFoods = (pattern: DietPattern) =>
  new Set(
    foodGroups.flatMap((group) =>
      group.foods.filter((food) => foodAllowed(pattern, group.name, food)),
    ),
  );
const EatingPatternPicker = ({
  value,
  set,
}: {
  value: DietPattern | undefined;
  set: (pattern: DietPattern) => void;
}) => (
  <section className="diet-pattern-picker">
    <div>
      <span>START HERE</span>
      <h3>How do you like to eat?</h3>
      <p>
        Choose one eating style. Religious, ethical, allergy, and
        clinician-provided rules are selected separately.
      </p>
    </div>
    <div>
      {dietPatterns.map((pattern) => (
        <button
          type="button"
          aria-pressed={value === pattern.name}
          key={pattern.name}
          className={value === pattern.name ? "selected" : ""}
          onClick={() => set(pattern.name)}
        >
          <i>{pattern.icon}</i>
          <b>{pattern.name}</b>
          <small>{pattern.description}</small>
        </button>
      ))}
    </div>
  </section>
);
const defaultMeals: MealPrefs = {
  dietPattern: undefined,
  religiousRules: [],
  medicalRestrictions: [],
  customDietRule: "",
  likes: [],
  dislikes: [],
  extrasLiked: "",
  extrasDisliked: "",
  health: "",
  allergies: "",
  style: "",
  mealsPerDay: 0,
  pantry: "",
  seasonings: "",
  mealIdeas: "",
  seasons: null,
  learnSpices: false,
  flavorStyles: [],
  weightUnit: undefined,
  macroGoal: undefined,
  macroApproach: undefined,
  moneySaver: false,
  // Build a complete calendar by default; pantry-only remains an explicit mode.
  pantryOnly: false,
  groceryStore: "",
  householdAdults: 1,
  householdChildren: 0,
  householdSameTastes: true,
  householdMembers: [],
  appliances: [],
  sweetTreat: false,
  maxRepeatsPerWeek: 2,
  repeatPreference: "Variety first",
  breakfastPreference: "Breakfast foods",
};
function Meals({
  data,
  setData,
}: {
  data: Saved;
  setData: Dispatch<SetStateAction<Saved>>;
}) {
  const createMediaUrl=useLocalMediaURLs();
  const captureMediaRequest=useMediaLifetime();
  const fetch:typeof premiumFetch=(input,init={})=>{
    const headers=new Headers(init.headers);
    headers.set('x-flowhf-expected-user',data.profileId || '');
    return premiumFetch(input,{...init,headers});
  };
  const [prefs, setPrefs] = useState<MealPrefs>(data.mealPrefs || defaultMeals);
  const [mode, setMode] = useState<"setup" | "plan">(
    data.mealPrefs ? "plan" : "setup",
  );
  const [setupStep, setSetupStep] = useState(0);
  const [category, setCategory] = useState(0);
  const [foodSearch, setFoodSearch] = useState("");
  const [customFood, setCustomFood] = useState("");
  const [visibleFoodCount, setVisibleFoodCount] = useState(18);
  const [planVersion, setPlanVersion] = useState(0);
  const householdAdults = Math.max(1, prefs.householdAdults || 1);
  const householdChildren = Math.max(0, prefs.householdChildren || 0);
  const householdSize = householdAdults + householdChildren;
  const householdMembers = Array.from(
    { length: householdSize },
    (_, index) =>
      prefs.householdMembers?.[index] ||
      ({
        name:
          index === 0
            ? "Me"
            : `${index < householdAdults ? "Adult" : "Child"} ${index < householdAdults ? index + 1 : index - householdAdults + 1}`,
        ageGroup: index < householdAdults ? "Adult" : "Child",
        likes: "",
        dislikes: "",
        allergies: "",
      } as HouseholdMember),
  );
  const nutritionTargets = useMemo(() => {
    if (
      !prefs.age ||
      !prefs.weight ||
      !prefs.height ||
      !prefs.weightUnit ||
      !prefs.heightUnit
    )
      return null;
    try {
      return calculateNutritionTargets({
        sex: data.sex || "Prefer not to say",
        age: prefs.age,
        weight: prefs.weight,
        weightUnit: prefs.weightUnit,
        height: prefs.height,
        heightUnit: prefs.heightUnit,
        activity: nutritionActivityKey(data.activity),
        workActivity: prefs.workActivity || "seated",
        exerciseActivity: prefs.exerciseActivity || "light",
        bodyComposition: prefs.bodyComposition,
        goal:
          prefs.macroGoal === "lose"
            ? "loss"
            : prefs.macroGoal === "gain"
              ? "gain"
              : "maintain",
        manualTargets:
          prefs.macroApproach === "custom" &&
          prefs.customProtein !== undefined &&
          prefs.customCarbs !== undefined &&
          prefs.customFat !== undefined
            ? {
                calories:
                  prefs.customProtein * 4 +
                  prefs.customCarbs * 4 +
                  prefs.customFat * 9,
                protein: prefs.customProtein,
                carbs: prefs.customCarbs,
                fat: prefs.customFat,
              }
            : undefined,
      });
    } catch {
      return null;
    }
  }, [
    prefs.age,
    prefs.weight,
    prefs.height,
    prefs.weightUnit,
    prefs.heightUnit,
    prefs.workActivity,
    prefs.exerciseActivity,
    prefs.bodyComposition,
    prefs.macroGoal,
    prefs.macroApproach,
    prefs.customProtein,
    prefs.customCarbs,
    prefs.customFat,
    data.sex,
    data.activity,
  ]);
  const updateHouseholdMember = (
    index: number,
    changes: Partial<HouseholdMember>,
  ) =>
    setPrefs((current) => {
      const members = Array.from(
        { length: householdSize },
        (_, i) => current.householdMembers?.[i] || householdMembers[i],
      );
      members[index] = { ...members[index], ...changes };
      return { ...current, householdMembers: members };
    });
  const [calendarView, setCalendarView] = useState<"day" | "week" | "month">(
    "day",
  );
  const [selectedMealDay, setSelectedMealDay] = useState(
    () => (new Date().getDay() + 6) % 7,
  );
  const [activeRecipe, setActiveRecipe] = useState<{
    meal: string;
    day: number;
    slot: number;
    dateLabel: string;
    recipeId?: string;
  } | null>(null);
  const [recipeGuideStep, setRecipeGuideStep] = useState(0);
  const [recipeGuidePlaying, setRecipeGuidePlaying] = useState(false);
  useEffect(() => {
    setRecipeGuideStep(0);
    setRecipeGuidePlaying(false);
  }, [activeRecipe?.meal, activeRecipe?.recipeId]);
  const [showGrocery, setShowGrocery] = useState(false);
  const [locationMessage, setLocationMessage] = useState("");
  const [localStores, setLocalStores] = useState<
    {
      name: string;
      address: string;
      distance: number;
      latitude: number;
      longitude: number;
      mapUrl?: string;
      osmId?: string;
    }[]
  >([]);
  const [detectedArea, setDetectedArea] = useState("");
  const [storesLoading, setStoresLoading] = useState(false);
  const [kitchenPhotos, setKitchenPhotos] = useState<
    { url: string; name: string; file: File }[]
  >([]);
  const [kitchenAnalysis, setKitchenAnalysis] = useState<{
    items: KitchenDetection[];
    notes: string[];
  } | null>(null);
  const [kitchenAnalyzing, setKitchenAnalyzing] = useState(false);
  const [kitchenAnalysisMessage, setKitchenAnalysisMessage] = useState("");
  const [liveRecipes, setLiveRecipes] = useState<LiveVideoRecipe[]>([]);
  const [liveRecipesLoading, setLiveRecipesLoading] = useState(false);
  const [recipeLibraryPage, setRecipeLibraryPage] = useState(0);
  const [recipeSearch, setRecipeSearch] = useState("");
  const [recipeSearchPending, setRecipeSearchPending] = useState(false);
  const [recipeSearchPage, setRecipeSearchPage] = useState(0);
  const [recipeSearchHasMore, setRecipeSearchHasMore] = useState(false);
  const [recipeResultFilter, setRecipeResultFilter] = useState<
    "all" | "best" | "quick" | "pantry" | "saved"
  >("all");
  const [recipeResultSort, setRecipeResultSort] = useState<
    "relevance" | "fastest" | "protein"
  >("relevance");
  const requestedPlanGeneration = useRef(data.mealPrefs?.mealSchedule === undefined);
  const [recipePeriodDrafts,setRecipePeriodDrafts] = useState<Record<string,string>>({});
  const recipeSearchRequest = useRef<AbortController | null>(null);
  const currentRecipeQuery = useRef(recipeSearch);
  currentRecipeQuery.current = recipeSearch;
  useEffect(() => () => recipeSearchRequest.current?.abort(), []);
  useEffect(() => {
    if (!recipeSearchRequest.current) return;
    recipeSearchRequest.current.abort();
    recipeSearchRequest.current = null;
    setRecipeSearchPending(false);
    setRecipeSearchPage(0);
    setRecipeSearchHasMore(false);
    setRecipeSearchMessage("Search changed. Submit your new search; previous results are retained.");
  }, [recipeSearch]);
  const [recipeSearchResults, setRecipeSearchResults] = useState<
    LiveVideoRecipe[]
  >([]);
  const [trendCategory, setTrendCategory] = useState(
    trendingRecipeCategories[0],
  );
  const [trendingRecipes, setTrendingRecipes] = useState<LiveVideoRecipe[]>([]);
  const [trendsLoading, setTrendsLoading] = useState(false);
  const [trendMessage, setTrendMessage] = useState("");
  const [recipeSearchMessage, setRecipeSearchMessage] = useState("");
  const [requestedRecipeTitle, setRequestedRecipeTitle] = useState("");
  const [favoriteStoreDraft, setFavoriteStoreDraft] = useState("");
  const [manualLocationDraft,setManualLocationDraft]=useState(prefs.manualLocation||"");
  const [showMealLogger, setShowMealLogger] = useState(false);
  const [mealLog, setMealLog] = useState({
    name: "",
    ingredients: "",
    servings: 1,
    calories: 0,
    protein: 0,
    carbs: 0,
    fat: 0,
    source: "flow-estimate" as OffPlanMeal["source"],
    notes: "",
  });
  const [mealLogMessage, setMealLogMessage] = useState("");
  const [mealPhoto, setMealPhoto] = useState("");
  const [mealScanning, setMealScanning] = useState(false);
  const [showRecipeUpload, setShowRecipeUpload] = useState(false);
  const [userRecipe, setUserRecipe] = useState({
    prepMinutesKnown: false, cookMinutesKnown: false, nutritionKnown: [] as string[],
    title: "",
    diet: prefs.dietPattern || "Omnivore",
    ingredients: "",
    instructions: "",
    servings: 1,
    prepMinutes: 0,
    cookMinutes: 0,
    calories: 0,
    protein: 0,
    carbs: 0,
    fat: 0,
    image: "",
  });
  const [userRecipeMessage, setUserRecipeMessage] = useState("");
  const [importUrl, setImportUrl] = useState("");
  const [importing, setImporting] = useState(false);
  const [importConfirmed, setImportConfirmed] = useState(false);
  const [importMessage, setImportMessage] = useState("");
  const [importDraft, setImportDraft] = useState<{
    prepMinutes?: number; cookMinutes?: number; totalMinutes?: number;
    calories?: number; protein?: number; carbs?: number; fat?: number;
    title: string;
    creator: string;
    image: string;
    sourceUrl: string;
    ingredients: string[];
    instructions: string[];
    servings: number;
    uncertain: boolean;
  } & RecipeSafetyComponents | null>(null);
  const kitchenAppliances = kitchenApplianceOptions;
  const selectedAppliances = prefs.appliances || [];
  const toggleAppliance = (appliance: string) =>
    setPrefs((current) => ({
      ...current,
      appliances: (current.appliances || []).includes(appliance)
        ? (current.appliances || []).filter((item) => item !== appliance)
        : [...(current.appliances || []), appliance],
    }));
  const nutrientLibrary = [
    { match: /chicken/, calories: 165, protein: 31, carbs: 0, fat: 4 },
    {
      match: /ground turkey|turkey/,
      calories: 170,
      protein: 22,
      carbs: 0,
      fat: 8,
    },
    {
      match: /ground beef|beef/,
      calories: 250,
      protein: 26,
      carbs: 0,
      fat: 17,
    },
    { match: /egg/, calories: 72, protein: 6, carbs: 0.4, fat: 5 },
    { match: /english muffin/, calories: 130, protein: 5, carbs: 25, fat: 1 },
    { match: /bread|toast/, calories: 90, protein: 4, carbs: 17, fat: 1 },
    { match: /cheese/, calories: 110, protein: 7, carbs: 1, fat: 9 },
    { match: /rice/, calories: 205, protein: 4, carbs: 45, fat: 0.4 },
    { match: /pasta|macaroni/, calories: 210, protein: 7, carbs: 42, fat: 1 },
    {
      match: /black beans|kidney beans|beans/,
      calories: 115,
      protein: 8,
      carbs: 20,
      fat: 0.5,
    },
    { match: /tuna/, calories: 120, protein: 26, carbs: 0, fat: 1 },
    { match: /salmon/, calories: 206, protein: 22, carbs: 0, fat: 12 },
    { match: /greek yogurt/, calories: 100, protein: 17, carbs: 6, fat: 0 },
    { match: /yogurt/, calories: 120, protein: 8, carbs: 17, fat: 2 },
    { match: /oat/, calories: 150, protein: 5, carbs: 27, fat: 3 },
    { match: /banana/, calories: 105, protein: 1, carbs: 27, fat: 0.4 },
    { match: /apple/, calories: 95, protein: 0.5, carbs: 25, fat: 0.3 },
    { match: /potato/, calories: 160, protein: 4, carbs: 37, fat: 0.2 },
    { match: /tortilla|wrap/, calories: 140, protein: 4, carbs: 24, fat: 4 },
    { match: /avocado/, calories: 240, protein: 3, carbs: 13, fat: 22 },
    { match: /olive oil|oil/, calories: 119, protein: 0, carbs: 0, fat: 14 },
  ];
  const calculateMealMacros = () => {
    const sourceText = mealLog.ingredients.trim() || mealLog.name.trim();
    const lines = sourceText
      .split(/\n|,/)
      .map((line) => line.trim())
      .filter(Boolean);
    let matched = 0;
    const total = lines.reduce(
      (sum, line) => {
        const lower = line.toLowerCase();
        const item = nutrientLibrary.find((food) => food.match.test(lower));
        if (!item) return sum;
        matched += 1;
        const normalized = lower.replace(
          /[¼⅓½⅔¾⅛⅜⅝⅞]/g,
          (value) =>
            ({
              "¼": "0.25",
              "⅓": "0.333",
              "½": "0.5",
              "⅔": "0.667",
              "¾": "0.75",
              "⅛": "0.125",
              "⅜": "0.375",
              "⅝": "0.625",
              "⅞": "0.875",
            })[value] || value,
        );
        const amount = Math.max(
          0.125,
          Math.min(32, Number(normalized.match(/\d+(?:\.\d+)?/)?.[0] || 1)),
        );
        let quantity = amount;
        if (/\b(oz|ounce|ounces)\b/.test(normalized))
          quantity = /cheese/.test(lower) ? amount : amount / 3.5;
        else if (/\b(g|gram|grams)\b/.test(normalized)) quantity = amount / 100;
        else if (/\b(lb|pound|pounds)\b/.test(normalized))
          quantity = amount * 4.536;
        else if (/\b(cup|cups)\b/.test(normalized)) {
          if (/beans/.test(lower)) quantity = amount * 2;
          else if (/oat/.test(lower)) quantity = amount * 2;
          else quantity = amount;
        } else if (/\b(tbsp|tablespoon|tablespoons)\b/.test(normalized))
          quantity = /oil/.test(lower) ? amount : amount / 8;
        else if (/\b(tsp|teaspoon|teaspoons)\b/.test(normalized))
          quantity = /oil/.test(lower) ? amount / 3 : amount / 24;
        return {
          calories: sum.calories + item.calories * quantity,
          protein: sum.protein + item.protein * quantity,
          carbs: sum.carbs + item.carbs * quantity,
          fat: sum.fat + item.fat * quantity,
        };
      },
      { calories: 0, protein: 0, carbs: 0, fat: 0 },
    );
    const divisor = Math.max(1, mealLog.servings);
    return {
      matched,
      totalLines: lines.length,
      calories: Math.round(total.calories / divisor),
      protein: Math.round(total.protein / divisor),
      carbs: Math.round(total.carbs / divisor),
      fat: Math.round(total.fat / divisor),
    };
  };
  const mealNutritionValid =
    [mealLog.calories, mealLog.protein, mealLog.carbs, mealLog.fat].every(
      (value) => Number.isFinite(value) && value >= 0,
    ) &&
    mealLog.calories <= 10000 &&
    mealLog.protein <= 1000 &&
    mealLog.carbs <= 2000 &&
    mealLog.fat <= 1000;
  const mealLogValid =
    mealLog.name.trim().length > 0 &&
    mealLog.name.trim().length <= 120 &&
    Number.isInteger(mealLog.servings) &&
    mealLog.servings >= 1 &&
    mealLog.servings <= 24 &&
    mealNutritionValid &&
    (mealLog.calories > 0 || mealLog.ingredients.trim().length > 0);
  const estimateMealMacros = () => {
    const estimate = calculateMealMacros();
    if (!estimate.matched) {
      setMealLogMessage(
        "Flow needs the ingredients and portions to estimate this meal. Add each ingredient on its own line, or use package or restaurant macros.",
      );
      return;
    }
    setMealLog((current) => ({
      ...current,
      calories: estimate.calories,
      protein: estimate.protein,
      carbs: estimate.carbs,
      fat: estimate.fat,
      source: "flow-estimate",
    }));
    setMealLogMessage(
      `Estimated per serving from ${estimate.matched} of ${estimate.totalLines} entered item${estimate.totalLines === 1 ? "" : "s"}. Review unmatched ingredients and use package labels when available.`,
    );
  };
  const saveOffPlanMeal = () => {
    if (!mealLogValid) {
      setMealLogMessage(
        "Fix the highlighted fields: add a meal name, use 1–24 servings, and enter nonnegative realistic nutrition values or ingredient amounts.",
      );
      return;
    }
    let values = mealLog;
    if (mealLog.calories === 0) {
      const estimate = calculateMealMacros();
      if (!estimate.matched) {
        setMealLogMessage(
          "Add recognized ingredient amounts or verified label nutrition before saving.",
        );
        return;
      }
      values = {
        ...mealLog,
        calories: estimate.calories,
        protein: estimate.protein,
        carbs: estimate.carbs,
        fat: estimate.fat,
        source: "flow-estimate",
      };
    }
    const entry: OffPlanMeal = {
      id: `meal-${Date.now()}-${crypto.randomUUID?.() || "entry"}`,
      date: new Date().toISOString(),
      name: values.name.trim(),
      ingredients: values.ingredients.trim(),
      servings: values.servings,
      calories: values.calories,
      protein: values.protein,
      carbs: values.carbs,
      fat: values.fat,
      source: values.source,
      notes: values.notes.trim(),
    };
    setData((current) => ({
      ...current,
      offPlanMeals: [...(current.offPlanMeals || []), entry],
    }));
    setMealLog({
      name: "",
      ingredients: "",
      servings: 1,
      calories: 0,
      protein: 0,
      carbs: 0,
      fat: 0,
      source: "flow-estimate",
      notes: "",
    });
    setMealLogMessage("Meal added to today’s macros.");
  };
  const scanMealPhoto = async (file: File) => {
    if(!confirmExternalMedia((message:string)=>window.confirm(message)))return;
    const isCurrent=captureMediaRequest();
    setMealScanning(true);
    setMealLogMessage("Scanning the plate and estimating portions…");
    try {
      const image = await prepareKitchenImage(file);
      if(!isCurrent())return;
      setMealPhoto(image);
      const response = await fetch("/api/meals/analyze", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ image }),
      });
      const result = (await response.json()) as {
        meal?: typeof mealLog & { confidence?: string; notes?: string };
        error?: string;
      };
      if(!isCurrent())return;
      if (!response.ok || !result.meal)
        throw new Error(result.error || "Meal scan failed.");
      setMealLog((current) => ({
        ...current,
        name: result.meal!.name,
        ingredients: result.meal!.ingredients,
        servings: result.meal!.servings,
        calories: result.meal!.calories,
        protein: result.meal!.protein,
        carbs: result.meal!.carbs,
        fat: result.meal!.fat,
        source: "flow-estimate",
        notes: result.meal!.notes || current.notes,
      }));
      setMealLogMessage(
        `Photo estimate (${result.meal.confidence || "low"} confidence). Check the ingredients, portions, and every macro below—tap any field to correct it before saving.`,
      );
    } catch (error) {
      if(!isCurrent())return;
      setMealLogMessage(
        error instanceof Error ? error.message : "Meal scanning failed.",
      );
    } finally {
      if(isCurrent())setMealScanning(false);
    }
  };
  const saveUserRecipe = () => {
    const ingredients = userRecipe.ingredients
      .split(/\n/)
      .map((item) => item.trim())
      .filter(Boolean);
    const instructions = userRecipe.instructions
      .split(/\n/)
      .map((item) => item.trim())
      .filter(Boolean);
    if (
      !userRecipe.title.trim() ||
      !ingredients.length ||
      !instructions.length || !parseRecipeYield(userRecipe.servings) ||
      [userRecipe.prepMinutes,userRecipe.cookMinutes,userRecipe.calories,userRecipe.protein,userRecipe.carbs,userRecipe.fat].some(value => !Number.isFinite(value) || value < 0)
    ) {
      setUserRecipeMessage(
        "Add a recipe name, ingredients, numbered steps, positive servings, and nonnegative times and nutrition values.",
      );
      return;
    }
    const recipe: UserRecipe = {
      id: `recipe-${Date.now()}`,
      title: userRecipe.title.trim(),
      diet: userRecipe.diet,
      image: userRecipe.image,
      ingredients,
      instructions,
      servings: Math.max(1, userRecipe.servings),
      prepMinutes: Math.max(0, userRecipe.prepMinutes),
      cookMinutes: Math.max(0, userRecipe.cookMinutes),
      prepMinutesKnown: userRecipe.prepMinutesKnown,
      cookMinutesKnown: userRecipe.cookMinutesKnown,
      nutritionBasis: "per-serving", nutritionDataSource: "User-entered values; not independently verified",
      nutritionKnown: userRecipe.nutritionKnown,
      calories: Math.max(0, userRecipe.calories),
      protein: Math.max(0, userRecipe.protein),
      carbs: Math.max(0, userRecipe.carbs),
      fat: Math.max(0, userRecipe.fat),
    };
    const safety = validateRecipe(recipe, restrictionProfileFromState(prefs));
    if (!safety.allowed) {
      setUserRecipeMessage(safety.notices.join(" ") || "This recipe conflicts with your saved restrictions. Correct it before saving.");
      return;
    }
    setData((current) => ({
      ...current,
      userRecipes: [...(current.userRecipes || []), recipe],
    }));
    setUserRecipe({
      ...userRecipe,
      title: "",
      ingredients: "",
      instructions: "",
      image: "",
      nutritionKnown: [], prepMinutesKnown: false, cookMinutesKnown: false,
      calories: 0,
      protein: 0,
      carbs: 0,
      fat: 0,
    });
    setUserRecipeMessage("Recipe saved to My Recipes.");
  };
  const importRecipeLink = async () => {
    if (!importUrl.trim()) return;
    setImporting(true);
    setImportMessage("Reading the source and preserving attribution…");
    try {
      const response = await fetch("/api/recipes/import", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: importUrl.trim() }),
      });
      const result = (await response.json()) as {
        draft?: typeof importDraft;
        notice?: string;
        error?: string;
      };
      if (!response.ok || !result.draft)
        throw new Error(result.error || "Recipe import failed.");
      setImportDraft({ ...result.draft, servings: result.draft.servings || 0 });
      setImportConfirmed(false);
      setImportMessage(
        result.notice || "Review the imported recipe before saving.",
      );
    } catch (error) {
      setImportDraft(null);
      setImportMessage(
        error instanceof Error ? error.message : "Recipe import failed.",
      );
    } finally {
      setImporting(false);
    }
  };
  const saveImportedRecipe = () => {
    if (
      !importDraft ||
      !importConfirmed ||
      !importDraft.title.trim() ||
      !importDraft.ingredients.length ||
      !importDraft.instructions.length
      || !parseRecipeYield(importDraft.servings)
    ) {
      setImportMessage(
        "Confirm the source, title, quantities, servings, and every instruction before saving.",
      );
      return;
    }
    const recipe: UserRecipe = {
      id: `imported-${Date.now()}`,
      ...Object.fromEntries(["sauces", "marinades", "seasonings", "garnishes", "toppings", "optional", "substitutions", "groceryItems"]
        .filter((key) => key in importDraft).map((key) => [key, importDraft[key as keyof RecipeSafetyComponents]])),
      title: importDraft.title.trim(),
      diet: prefs.dietPattern || "Custom",
      image: importDraft.image,
      ingredients: importDraft.ingredients,
      instructions: importDraft.instructions,
      servings: Math.max(1, importDraft.servings),
      prepMinutes: importDraft.prepMinutes ?? 0,
      cookMinutes: importDraft.cookMinutes ?? 0,
      prepMinutesKnown: importDraft.prepMinutesKnown,
      cookMinutesKnown: importDraft.cookMinutesKnown,
      calories: importDraft.calories ?? 0,
      protein: importDraft.protein ?? 0,
      carbs: importDraft.carbs ?? 0,
      fat: importDraft.fat ?? 0,
      fiber: importDraft.fiber, sodium: importDraft.sodium, potassium: importDraft.potassium,
      nutritionBasis: importDraft.nutritionBasis,
      nutritionDataSource: importDraft.nutritionDataSource,
      nutritionServingSize: importDraft.nutritionServingSize,
      nutritionKnown: importDraft.nutritionKnown,
      creator: importDraft.creator,
      sourceUrl: importDraft.sourceUrl,
      imported: true,
    };
    const safety = validateRecipe(recipe, restrictionProfileFromState(prefs));
    if (!safety.allowed) {
      setImportMessage(safety.notices.join(" ") || "This recipe conflicts with your current restrictions. Review it before saving.");
      return;
    }
    setData((current) => ({
      ...current,
      userRecipes: [...(current.userRecipes || []), recipe],
    }));
    setImportUrl("");
    setImportDraft(null);
    setImportConfirmed(false);
    setImportMessage(
      "Recipe saved privately with its creator and source. Nutrition remains unavailable until verified quantities are entered.",
    );
  };
  useEffect(() => {
    const timer = setTimeout(
      () => setData((current) => ({ ...current, mealPrefs: prefs })),
      200,
    );
    return () => clearTimeout(timer);
  }, [prefs, setData]);
  useEffect(() => {
    const manual=prefs.manualLocation?.trim();
    if (prefs.locationChoice!=="location" || (!prefs.coordinates&&!manual)) return;
    const controller = new AbortController();
    setLocalStores([]);
    setDetectedArea("");
    setStoresLoading(true);
    const query=prefs.coordinates?`lat=${prefs.coordinates.latitude}&lon=${prefs.coordinates.longitude}&accuracy=${prefs.coordinates.accuracy || 0}`:`place=${encodeURIComponent(manual!)}`;
    premiumFetch(
      `/api/grocery/stores?${query}`,
      { signal: controller.signal,headers:{'x-flowhf-expected-user':data.profileId || ''} },
    )
      .then(async(response) => {
        const body=await response.json() as {error?:unknown;[key:string]:unknown};
        if (!response.ok) throw new Error(typeof body?.error==="string"?body.error:"Nearby stores request failed.");
        return body;
      })
      .then(decodeStoreDiscovery)
      .then(
        (result) => {
          setLocalStores(result.stores || []);
          setDetectedArea(result.area || "");
          setLocationMessage(
            result.stores?.length
              ? `Found ${result.stores.length} mapped grocery stores${result.area ? ` near ${result.area}` : " near the shared location"}${result.accuracyMeters ? ` (device accuracy about ${Math.round(result.accuracyMeters)} meters)` : ""}.`
              : "No nearby mapped stores were found. You can still choose a favorite store.",
          );
        },
      )
      .catch((error) => {
        if (controller.signal.aborted) return;
        setLocationMessage(
          error instanceof Error?error.message:"Nearby stores could not be loaded right now. You can still choose a favorite store.",
        );
      })
      .finally(() => { if (!controller.signal.aborted) setStoresLoading(false); });
    return () => controller.abort();
  }, [prefs.locationChoice,prefs.manualLocation,prefs.coordinates?.latitude, prefs.coordinates?.longitude, prefs.coordinates?.accuracy]);
  useEffect(() => {
    if (mode !== "plan") return;
    const pantry = (prefs.pantry || "")
      .split(/,|\n/)
      .map((item) => item.trim())
      .filter(Boolean);
    const discovery = [...pantry, ...prefs.likes].slice(0, 8);
    const controller = new AbortController();
    setLiveRecipesLoading(true);
    const params = discovery.length
      ? `ingredients=${encodeURIComponent(discovery.join(","))}&page=${recipeLibraryPage}&creator=1`
      : `page=${recipeLibraryPage}`;
    premiumFetch(`/api/recipes/search?${params}`, { signal: controller.signal,headers:{'x-flowhf-expected-user':data.profileId || ''} })
      .then((response) => {
        if (!response.ok) throw new Error("Recipe discovery request failed.");
        return response.json();
      })
      .then(decodeRecipeDiscovery)
      .then((result) =>
        setLiveRecipes((current) =>
          recipeLibraryPage
            ? [...current, ...(result.recipes || [])].filter(
                (recipe, index, list) =>
                  list.findIndex((item) => item.id === recipe.id) === index,
              )
            : result.recipes || [],
        ),
      )
      .catch((error) => {
        if (error?.name !== "AbortError") setRecipeSearchMessage("Recipes could not be loaded. Your saved recipes have not changed; try searching again.");
      })
      .finally(() => { if (!controller.signal.aborted) setLiveRecipesLoading(false); });
    return () => controller.abort();
  }, [mode, prefs.pantry, prefs.likes.join("|"), recipeLibraryPage]);
  const toggle = (food: string, kind: "likes" | "dislikes") =>
    setPrefs((p) => {
      const other = kind === "likes" ? "dislikes" : "likes";
      return {
        ...p,
        [kind]: p[kind].includes(food)
          ? p[kind].filter((x) => x !== food)
          : [...p[kind], food],
        [other]: p[other].filter((x) => x !== food),
      };
    });
  const addCustomFood = (kind: "likes" | "dislikes") => {
    const food = customFood.trim();
    if (!food) return;
    setPrefs((current) => ({
      ...current,
      [kind]: current[kind].some(
        (item) => item.toLowerCase() === food.toLowerCase(),
      )
        ? current[kind]
        : [...current[kind], food],
      [kind === "likes" ? "dislikes" : "likes"]: current[
        kind === "likes" ? "dislikes" : "likes"
      ].filter((item) => item.toLowerCase() !== food.toLowerCase()),
    }));
    setCustomFood("");
  };
  const searchRecipeLibrary = async (append = false) => {
    const query = recipeSearch.trim();
    if (!query || recipeSearchRequest.current) return;
    const requestedPage = append ? recipeSearchPage + 1 : 0;
    // Discovery alone must never populate an empty saved meal calendar.
    requestedPlanGeneration.current = false;
    const controller = new AbortController();
    recipeSearchRequest.current = controller;
    const isCurrent = () => recipeSearchRequest.current === controller && !controller.signal.aborted && currentRecipeQuery.current.trim() === query;
    setRecipeSearchPending(true);
    setRecipeSearchMessage(`Searching recipes for “${query}”…`);
    try {
      const response = await fetch(
        `/api/recipes/search?q=${encodeURIComponent(query)}&creator=1&page=${requestedPage}`,
        { signal: controller.signal },
      );
      const result = (await response.json()) as {
        recipes?: LiveVideoRecipe[];
        counts?: { exact: number; close: number; broad: number };
        error?: string;
        warning?: string;
        page?: number;
        hasMore?: boolean;
        totalCompatible?: number;
      };
      if (!response.ok)
        throw new Error(
          result.error || "Recipe search could not be completed.",
        );
      if (!isCurrent()) return;
      if (!Array.isArray(result.recipes)) throw new Error("Recipe search returned an incomplete response. Please retry.");
      const matches = decodeRecipeDiscovery(result).recipes;
      setRecipeSearchResults((current) =>
        (append ? [...current, ...matches] : matches).filter(
          (recipe, index, list) =>
            list.findIndex((item) => item.id === recipe.id) === index,
        ),
      );
      setRecipeSearchPage(requestedPage);
      setRecipeSearchHasMore(Boolean(result.hasMore));
      const counts = result.counts || {
        exact: 0,
        close: 0,
        broad: matches.length,
      };
      setRecipeSearchMessage(
        !matches.length
          ? append
            ? `You’ve reached the end of the currently available “${query}” recipes. Search another dish or ingredient to keep discovering.`
            : `No recipe result was found for “${query}.” Try another dish, ingredient, cuisine, or appliance.`
          : counts.exact
            ? `${counts.exact} exact match${counts.exact === 1 ? "" : "es"}, ${counts.close} close, and ${counts.broad} broader result${counts.broad === 1 ? "" : "s"} for “${query}.”${append ? " More compatible recipes were added." : ""}`
            : `No exact “${query}” recipe was found. Showing ${counts.close} close and ${counts.broad} broader result${counts.close + counts.broad === 1 ? "" : "s"}, clearly labeled.`,
      );
      setLiveRecipes((current) =>
        [...matches, ...current].filter(
          (recipe, index, list) =>
            list.findIndex((item) => item.id === recipe.id) === index,
        ),
      );
      if (result.warning) setRecipeSearchMessage(current => `${current} ${result.warning}`);
    } catch (error) {
      if (!isCurrent()) return;
      setRecipeSearchMessage(
        error instanceof Error
          ? error.message
          : "Recipe search is temporarily unavailable. Please try again.",
      );
    } finally {
      if (recipeSearchRequest.current === controller) {
        recipeSearchRequest.current = null;
        setRecipeSearchPending(false);
      }
    }
  };
  const loadTrendCategory = async (category: string) => {
    setTrendCategory(category);
    const preferenceQuery = [
      prefs.dietPattern && prefs.dietPattern !== "Balanced" ? prefs.dietPattern : "",
      prefs.macroApproach === "high-protein" || prefs.macroGoal === "gain"
        ? "high protein"
        : prefs.macroGoal === "lose"
          ? "lower calorie high protein"
          : "",
      prefs.moneySaver ? "budget meal prep" : "trending recipe",
      ...prefs.likes.slice(0, 2),
    ].filter(Boolean).join(" ");
    const discoveryQuery = category === "Trending for you" ? preferenceQuery : category;
    setTrendsLoading(true);
    setTrendMessage(
      `Finding complete, source-attributed ${category.toLowerCase()} recipes that fit your settings…`,
    );
    try {
      const response = await fetch(
        `/api/recipes/search?q=${encodeURIComponent(discoveryQuery)}&creator=1`,
      );
      const result = (await response.json()) as {
        recipes?: LiveVideoRecipe[];
        error?: string;
      };
      if (!response.ok)
        throw new Error(
          result.error || "Trend discovery is temporarily unavailable.",
        );
      const complete = (result.recipes || []).filter(recipeCanEnterPlan);
      setTrendingRecipes(complete);
      setLiveRecipes((current) =>
        [...complete, ...current].filter(
          (recipe, index, list) =>
            list.findIndex((item) => item.id === recipe.id) === index,
        ),
      );
      setTrendMessage(
        complete.length
          ? `${complete.length} complete, attributed recipe${complete.length === 1 ? "" : "s"} found. Safety rules are applied before anything appears below.`
          : `No complete attributed recipe is currently available for this category. Flow will not fabricate one.`,
      );
    } catch (error) {
      setTrendingRecipes([]);
      setTrendMessage(
        error instanceof Error
          ? error.message
          : "Trend discovery is temporarily unavailable.",
      );
    } finally {
      setTrendsLoading(false);
    }
  };
  useEffect(() => {
    if (mode === "plan") void loadTrendCategory("Trending for you");
  }, [mode, prefs.dietPattern, prefs.macroGoal, prefs.macroApproach, prefs.moneySaver]);
  const setMealDietPattern = (dietPattern: DietPattern) => {
    setPrefs((current) => ({
      ...current,
      dietPattern,
    }));
  };
  const updatePrefs = (changes: Partial<MealPrefs>) =>
    setPrefs((current) => ({ ...current, ...changes }));
  const save = () => {
    requestedPlanGeneration.current = true;
    const regenerated = { ...prefs, mealSchedule: undefined, mealRecipeIds: {}, mealGroceryOverrides: [] };
    setPrefs(regenerated);
    setData({ ...data, mealPrefs: regenerated });
    setMode("plan");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const legacyPantryItems = (prefs.pantry || "")
    .split(/,|\n/)
    .map((x) => x.trim())
    .filter(Boolean);
  // Older profiles saved everything in one field. Partition those values at
  // read time so a saved spice cannot re-enter the meal-combination engine.
  const pantryFoodItems = legacyPantryItems.filter(
    (item) => !isSeasoningIngredient(item),
  );
  const pantrySeasoningItems = [
    ...new Set([
      ...legacyPantryItems.filter(isSeasoningIngredient),
      ...(prefs.seasonings || "")
        .split(/,|\n/)
        .map((x) => x.trim())
        .filter(Boolean),
    ]),
  ];
  const pantryItems = [...pantryFoodItems, ...pantrySeasoningItems];
  const weightKg = prefs.weight
    ? prefs.weightUnit === "kg"
      ? prefs.weight
      : prefs.weight / 2.2046
    : 0;
  const proteinRange = weightKg
    ? `${Math.round(weightKg * (prefs.macroGoal === "gain" ? 1.4 : 1.2))}–${Math.round(weightKg * (prefs.macroGoal === "gain" ? 1.8 : 1.6))}g`
    : "Add your weight for a starting range";
  const targetDays = prefs.targetDate
    ? Math.max(
        0,
        Math.ceil(
          (new Date(`${prefs.targetDate}T12:00:00`).getTime() - Date.now()) /
            86400000,
        ),
      )
    : 0;
  const targetWeeks = targetDays ? Math.max(1, Math.ceil(targetDays / 7)) : 0;
  const weightChange =
    prefs.weight && prefs.goalWeight
      ? Math.abs(prefs.weight - prefs.goalWeight)
      : 0;
  const weeklyChange =
    weightChange && targetWeeks ? weightChange / targetWeeks : 0;
  const weightUnitLabel = prefs.weightUnit || "lb";
  const paceNeedsCare = weeklyChange > (prefs.weightUnit === "kg" ? 0.9 : 2);
  const videoMealOptions = [
    {
      title: "Marianna's Pantry Teriyaki Chicken Lettuce Wraps",
      diets: ["Omnivore"],
      required: [
        "coconut aminos",
        "sesame oil",
        "rice vinegar",
        "maple syrup",
        "sriracha",
        "ground ginger",
        "olive oil",
        "yellow onion",
        "garlic",
        "baby bella mushrooms",
        "lean ground chicken",
        "carrots",
        "green onions",
        "water chestnuts",
        "lettuce",
      ],
      allergens: ["sesame"],
    },
    {
      title: "Aussie Fitness Honey BBQ Chicken Mac & Cheese",
      diets: ["Omnivore"],
      required: [
        "chicken breast",
        "salt",
        "onion powder",
        "smoked paprika",
        "garlic powder",
        "olive oil",
        "honey",
        "sugar-free BBQ sauce",
        "macaroni pasta",
        "fat-free evaporated milk",
        "light cream cheese",
        "chicken stock powder",
        "light cheddar cheese",
      ],
      allergens: ["milk", "dairy", "wheat", "gluten"],
    },
    {
      title: "USDA Baked Tofu Bites",
      diets: ["Vegan", "Vegetarian", "Pescatarian", "Omnivore"],
      required: [
        "tofu",
        "hoisin sauce",
        "soy sauce",
        "whole-wheat flour",
        "cornmeal",
      ],
      allergens: ["soy", "wheat", "gluten"],
    },
    {
      title: "Oven-Baked Pancakes With Spiced Pears",
      diets: ["Vegetarian", "Pescatarian", "Omnivore"],
      required: [
        "whole-wheat pancake mix",
        "pears",
        "cornstarch",
        "pumpkin pie spice",
        "vanilla",
      ],
      allergens: ["wheat", "gluten"],
    },
    {
      title: "USDA Baked Tilapia Fish Fillets",
      diets: ["Carnivore", "Pescatarian", "Omnivore"],
      required: ["tilapia", "breadcrumbs", "mayonnaise", "herbs de provence"],
      allergens: ["fish", "egg", "wheat", "gluten"],
    },
    {
      title: "USDA Baked Carrot Fries With Yogurt-Sunflower Seed Butter Dip",
      diets: ["Vegetarian", "Pescatarian", "Omnivore"],
      required: [
        "greek yogurt",
        "sunflower seed butter",
        "carrots",
        "canola oil",
      ],
      allergens: ["milk", "dairy", "sunflower"],
    },
    {
      title: "USDA Fresh Veggie Wraps",
      diets: ["Vegetarian", "Pescatarian", "Omnivore"],
      required: [
        "tomatoes",
        "cream cheese",
        "whole-wheat tortillas",
        "romaine lettuce",
        "red bell pepper",
        "cucumber",
      ],
      allergens: ["milk", "dairy", "wheat", "gluten"],
    },
    {
      title: "USDA Berry Medley and Quinoa Breakfast Bake",
      diets: ["Vegetarian", "Pescatarian", "Omnivore"],
      required: [
        "quinoa",
        "oats",
        "brown sugar",
        "cinnamon",
        "milk",
        "vanilla",
        "berries",
      ],
      allergens: ["milk", "dairy"],
    },
    {
      title: "USDA Cheesy Bean Tostadas",
      diets: ["Vegetarian", "Pescatarian", "Omnivore"],
      required: ["refried beans", "corn tortillas", "cheddar cheese"],
      allergens: ["milk", "dairy"],
    },
    {
      title: "USDA Ground Turkey Wraps or Pinwheels",
      diets: ["Omnivore"],
      required: [
        "ground turkey",
        "green peas",
        "cheddar cheese",
        "carrots",
        "ranch dressing",
        "whole-wheat tortillas",
      ],
      allergens: ["milk", "dairy", "egg", "wheat", "gluten"],
    },
  ];
  const availableRemoteRecipes = [
    ...(prefs.addedRecipes || []),
    ...liveRecipes,
  ].filter(
    (recipe, index, list) =>
      list.findIndex((item) => item.id === recipe.id) === index,
  );
  const remoteMealOptions = availableRemoteRecipes.filter(recipeCanEnterPlan).map((recipe) => ({
    title: recipe.title,
    diets: [] as string[], // Unknown classifications are not five fabricated dietary badges.
    required: recipe.ingredientNames,
    allergens: recipe.ingredientNames,
  }));
  const allVideoMealOptions = [
    ...videoMealOptions,
    ...(data.userRecipes || []).map((recipe) => ({ title: recipe.title, diets: [] as string[], required: recipe.ingredients, allergens: [] as string[] })),
    ...remoteMealOptions.filter(
      (remote) =>
        !videoMealOptions.some(
          (local) => local.title.toLowerCase() === remote.title.toLowerCase(),
        ),
    ),
  ];
  const hasPantry = (pattern: RegExp) =>
    pantryFoodItems.some((item) => pattern.test(normalizeIngredient(item)));
  const pantryMatch = (pattern: RegExp, fallback: string) =>
    pantryFoodItems.find((item) => pattern.test(normalizeIngredient(item))) || fallback;
  const basicPantryOptions = [
    hasPantry(/english muffin/) &&
    hasPantry(/egg/) &&
    hasPantry(/cheese|cheddar|american|mozzarella/)
      ? {
          title: "Egg & Cheese English Muffin Breakfast Sandwich",
          diets: ["Vegetarian", "Pescatarian", "Omnivore"],
          required: ["English muffin", "egg", "cheese"],
          allergens: ["egg", "milk", "dairy", "wheat", "gluten"],
        }
      : null,
    hasPantry(/chicken/) && hasPantry(/rice/)
      ? {
          title: "Simple Chicken & Rice Bowl",
          diets: ["Omnivore"],
          required: ["chicken", "rice"],
          allergens: [],
        }
      : null,
    hasPantry(/tuna/) && hasPantry(/bread|wrap|tortilla/)
      ? {
          title: "Simple Tuna Sandwich or Wrap",
          diets: ["Pescatarian", "Omnivore"],
          required: ["tuna", hasPantry(/wrap|tortilla/) ? "wrap" : "bread"],
          allergens: ["fish", "wheat", "gluten"],
        }
      : null,
    hasPantry(/beans|black beans|kidney beans|chickpeas/) && hasPantry(/rice/)
      ? {
          title: "Simple Beans & Rice Bowl",
          diets: ["Vegan", "Vegetarian", "Pescatarian", "Omnivore"],
          required: ["beans", "rice"],
          allergens: [],
        }
      : null,
    hasPantry(/egg/) && hasPantry(/bread|toast/)
      ? {
          title: "Eggs on Toast",
          diets: ["Vegetarian", "Pescatarian", "Omnivore"],
          required: ["egg", "bread"],
          allergens: ["egg", "wheat", "gluten"],
        }
      : null,
    hasPantry(/oat/) &&
    hasPantry(/banana|apple|berries|strawberr|blueberr|peach/)
      ? {
          title: "Fruit Oatmeal Bowl",
          diets: ["Vegan", "Vegetarian", "Pescatarian", "Omnivore"],
          required: [
            pantryMatch(/oat/, "oats"),
            pantryMatch(
              /banana|apple|berries|strawberr|blueberr|peach/,
              "fruit",
            ),
          ],
          allergens: [],
        }
      : null,
    hasPantry(/yogurt/) &&
    hasPantry(/banana|apple|berries|strawberr|blueberr|peach/)
      ? {
          title: "Yogurt & Fruit Bowl",
          diets: ["Vegetarian", "Pescatarian", "Omnivore"],
          required: [
            pantryMatch(/yogurt/, "yogurt"),
            pantryMatch(
              /banana|apple|berries|strawberr|blueberr|peach/,
              "fruit",
            ),
          ],
          allergens: ["milk", "dairy"],
        }
      : null,
    hasPantry(/pasta|spaghetti|macaroni/) &&
    hasPantry(/marinara|pasta sauce|tomato sauce/)
      ? {
          title: "Simple Pasta With Tomato Sauce",
          diets: ["Vegan", "Vegetarian", "Pescatarian", "Omnivore"],
          required: ["pasta", "tomato sauce"],
          allergens: ["wheat", "gluten"],
        }
      : null,
    hasPantry(/tortilla|wrap/) && hasPantry(/cheese|cheddar|mozzarella/)
      ? {
          title: "Simple Cheese Quesadilla",
          diets: ["Vegetarian", "Pescatarian", "Omnivore"],
          required: ["tortilla", "cheese"],
          allergens: ["milk", "dairy", "wheat", "gluten"],
        }
      : null,
    hasPantry(/bread/) && hasPantry(/cheese|cheddar|american|mozzarella/)
      ? {
          title: "Simple Grilled Cheese Sandwich",
          diets: ["Vegetarian", "Pescatarian", "Omnivore"],
          required: ["bread", "cheese"],
          allergens: ["milk", "dairy", "wheat", "gluten"],
        }
      : null,
    hasPantry(/ground turkey|ground beef/) && hasPantry(/rice/)
      ? {
          title: "Ground Turkey or Beef Rice Bowl",
          diets: ["Omnivore"],
          required: [
            hasPantry(/ground turkey/) ? "ground turkey" : "ground beef",
            "rice",
          ],
          allergens: [],
        }
      : null,
    hasPantry(/chicken/) &&
    hasPantry(/broccoli|carrot|green beans|spinach|pepper|vegetable/)
      ? {
          title: "Simple Chicken & Vegetable Plate",
          diets: ["Omnivore"],
          required: [
            pantryMatch(/chicken/, "chicken"),
            pantryMatch(
              /broccoli|carrot|green beans|spinach|pepper|vegetable/,
              "vegetables",
            ),
          ],
          allergens: [],
        }
      : null,
  ].filter(Boolean) as typeof videoMealOptions;
  // Only actual foods may become meal components. Seasonings remain available
  // for flavor and grocery subtraction, but never enter protein/produce/starch slots.
  const pantryBy = (pattern: RegExp) =>
    pantryFoodItems.filter((item) => pattern.test(normalizeIngredient(item)));
  const pantryProteins = pantryBy(
    /chicken|turkey|beef|pork|ham|tuna|salmon|fish|shrimp|egg|tofu|tempeh|seitan|beans|lentil|chickpea/,
  ).filter((item) => ['Protein', 'Legume'].includes(ingredientCategory(item)));
  const pantryStarches = pantryBy(/rice|quinoa|couscous|potato|sweet potato/);
  const pantryBreads = pantryBy(/bread|english muffin|bagel|bun/);
  const pantryWraps = pantryBy(/tortilla|wrap|pita/);
  const pantryPastas = pantryBy(/pasta|spaghetti|macaroni|noodle/);
  const pantryVegetables = pantryBy(
    /broccoli|carrot|green bean|spinach|pepper|peas|corn|cabbage|kale|lettuce|tomato|zucchini|vegetable/,
  ).filter((item) => ingredientCategory(item) === 'Vegetable');
  const pantryFruits = pantryBy(
    /banana|apple|berr|strawberr|blueberr|peach|mango|pineapple|grape|fruit/,
  );
  const pantryCheeses = pantryBy(
    /cheese|cheddar|american|mozzarella|provolone|swiss/,
  );
  const dietForIngredients = (items: string[]) => {
    const text = items.join(" ").toLowerCase();
    if (/chicken|turkey|beef|pork|ham/.test(text)) return ["Omnivore"];
    if (/tuna|salmon|fish|shrimp/.test(text))
      return ["Pescatarian", "Omnivore"];
    if (/egg|cheese|yogurt/.test(text))
      return ["Vegetarian", "Pescatarian", "Omnivore"];
    return ["Vegan", "Vegetarian", "Pescatarian", "Omnivore"];
  };
  const simpleOption = (title: string, required: string[]) => ({
    title,
    diets: dietForIngredients(required),
    required,
    allergens: [
      ...(/egg/i.test(required.join(" ")) ? ["egg"] : []),
      ...(/cheese|yogurt/i.test(required.join(" ")) ? ["milk", "dairy"] : []),
      ...(/bread|muffin|bagel|bun|wrap|tortilla|pita|pasta|spaghetti|macaroni|noodle/i.test(
        required.join(" "),
      )
        ? ["wheat", "gluten"]
        : []),
      ...(/tuna|salmon|fish|shrimp/i.test(required.join(" ")) ? ["fish"] : []),
    ],
  });
  const expandedSimplePantryOptions = [
    ...pantryProteins.flatMap((protein) =>
      pantryStarches.map((starch) =>
        simpleOption(`${protein} & ${starch} Bowl`, [protein, starch]),
      ),
    ),
    ...pantryProteins.flatMap((protein) =>
      pantryVegetables.map((vegetable) =>
        simpleOption(`${protein} & ${vegetable} Plate`, [protein, vegetable]),
      ),
    ),
    ...pantryProteins.flatMap((protein) =>
      pantryBreads.map((bread) =>
        simpleOption(`${protein} ${bread} Sandwich`, [protein, bread]),
      ),
    ),
    ...pantryProteins.flatMap((protein) =>
      pantryWraps.map((wrap) =>
        simpleOption(`${protein} ${wrap} Wrap`, [protein, wrap]),
      ),
    ),
    ...pantryCheeses.flatMap((cheese) =>
      pantryWraps.map((wrap) =>
        simpleOption(`${cheese} ${wrap} Quesadilla`, [cheese, wrap]),
      ),
    ),
    ...pantryPastas.flatMap((pasta) =>
      pantryProteins.map((protein) =>
        simpleOption(`${protein} & ${pasta}`, [protein, pasta]),
      ),
    ),
    ...pantryPastas.flatMap((pasta) =>
      pantryVegetables.map((vegetable) =>
        simpleOption(`${vegetable} ${pasta}`, [vegetable, pasta]),
      ),
    ),
    ...pantryFruits.flatMap((fruit) =>
      pantryBy(/oat/).map((oats) =>
        simpleOption(`${fruit} ${oats} Bowl`, [fruit, oats]),
      ),
    ),
    ...pantryFruits.flatMap((fruit) =>
      pantryBy(/yogurt/).map((yogurt) =>
        simpleOption(`${fruit} & ${yogurt} Bowl`, [fruit, yogurt]),
      ),
    ),
    ...pantryFruits.flatMap((fruit) =>
      pantryBy(/milk|yogurt/).map((base) =>
        simpleOption(`${fruit} ${base} Smoothie`, [fruit, base]),
      ),
    ),
    ...pantryBy(/egg/).flatMap((egg) =>
      pantryVegetables.map((vegetable) =>
        simpleOption(`${vegetable} Egg Scramble`, [egg, vegetable]),
      ),
    ),
    ...pantryBy(/egg/).flatMap((egg) =>
      pantryCheeses.map((cheese) =>
        simpleOption(`${cheese} Egg Omelet`, [egg, cheese]),
      ),
    ),
  ].filter(
    (meal, index, list) =>
      list.findIndex(
        (other) => other.title.toLowerCase() === meal.title.toLowerCase(),
      ) === index,
  );
  const allSimplePantryOptions = [
    ...basicPantryOptions,
    ...expandedSimplePantryOptions,
  ].filter(
    (meal, index, list) =>
      list.findIndex(
        (other) => other.title.toLowerCase() === meal.title.toLowerCase(),
      ) === index,
  );
  if (
    selectedAppliances.includes("Ninja Creami") &&
    pantryFruits.length &&
    pantryBy(/yogurt|milk/).length
  )
    allSimplePantryOptions.push(
      simpleOption(`Ninja Creami ${pantryFruits[0]} Frozen Yogurt`, [
        pantryFruits[0],
        pantryBy(/yogurt|milk/)[0],
      ]),
    );
  if (
    selectedAppliances.includes("Instant Pot / pressure cooker") &&
    hasPantry(/chicken/) &&
    hasPantry(/rice/)
  )
    allSimplePantryOptions.push(
      simpleOption("Instant Pot Chicken & Rice", [
        pantryMatch(/chicken/, "chicken"),
        pantryMatch(/rice/, "rice"),
      ]),
    );
  allVideoMealOptions.push(
    ...allSimplePantryOptions.filter(
      (basic) =>
        !allVideoMealOptions.some(
          (option) => option.title.toLowerCase() === basic.title.toLowerCase(),
        ),
    ),
  );
  const selectedFlavorStyles = prefs.flavorStyles || [];
  const verifiedVideoRecipes: Record<
    string,
    {
      ingredients: string[];
      prepMinutes: number;
      cookMinutes: number;
      instructions: string[];
      cookingGuides: string[];
      caloriesEstimate: number;
      proteinEstimate: number;
      flavor: string;
      servings: number;
      videoId: string;
      sourceLabel: string;
      sourceUrl: string;
    }
  > = {
    "marianna's pantry teriyaki chicken lettuce wraps": {
      servings: 3,
      videoId: "",
      sourceLabel:
        "Marianna Moore · Marianna's Pantry original published recipe",
      sourceUrl: "https://mariannaspantry.com/teriyaki-chicken-lettuce-wraps/",
      prepMinutes: 15,
      cookMinutes: 15,
      caloriesEstimate: 393,
      proteinEstimate: 26.3,
      ingredients: [
        "¼ cup coconut aminos",
        "3 teaspoons sesame oil",
        "2 teaspoons rice vinegar",
        "2 tablespoons maple syrup",
        "2 teaspoons sriracha",
        "¼ teaspoon ground ginger",
        "1 tablespoon olive oil",
        "½ yellow onion, diced",
        "3 garlic cloves, minced",
        "1 cup baby bella mushrooms, minced",
        "1 pound lean ground chicken",
        "½ cup shredded carrots",
        "2 green onions, diced",
        "½ of an 8-ounce can water chestnuts, diced",
        "Salt and pepper to taste",
        "Bibb or romaine lettuce leaves",
      ],
      cookingGuides: [
        "Cook the onion for about 3 minutes, then the mushrooms for about 3 minutes more.",
        "Cook ground chicken completely to 165°F before adding the final sauce and vegetables.",
      ],
      instructions: [
        "Whisk together the coconut aminos, sesame oil, rice vinegar, maple syrup, sriracha, and ginger; set the sauce aside.",
        "Warm the olive oil in a large pan over medium heat. Cook the onion for about 3 minutes, then add the mushrooms and cook about 3 minutes more. Stir in the garlic.",
        "Add the ground chicken, break it into small pieces, and cook until browned and fully cooked to 165°F. Stir in the carrots and cook for 2–3 minutes.",
        "Pour in the prepared sauce. Add the green onions and water chestnuts, then cook for another 3 minutes while stirring. Season to taste.",
        "Spoon the filling into 2–3 lettuce leaves per serving. Refrigerate leftovers in an airtight container for up to 3 days.",
      ],
      flavor:
        "Sweet, savory, tangy, and gently spicy. The creator reports approximately 393 calories, 26.3g protein, 21g carbohydrate, and 22.8g fat per serving.",
    },
    "egg & cheese english muffin breakfast sandwich": {
      servings: 1,
      videoId: "hH7OJsKc6rY",
      sourceLabel: "Fried Egg & Cheese English Muffin Sandwich cooking video",
      sourceUrl: "https://www.youtube.com/watch?v=hH7OJsKc6rY",
      prepMinutes: 3,
      cookMinutes: 7,
      caloriesEstimate: 330,
      proteinEstimate: 19,
      ingredients: ["1 English muffin, split", "1 large egg", "1 slice cheese"],
      cookingGuides: [
        "Toast the English muffin until lightly crisp.",
        "Cook the egg until both white and yolk reach the doneness you prefer; for higher-risk household members, cook the egg to 160°F.",
      ],
      instructions: [
        "Split and toast the English muffin.",
        "Heat a nonstick skillet over medium heat. Crack in the egg and cook until the white is fully set; flip if desired.",
        "Place the cheese over the hot egg for the final 30–60 seconds so it softens.",
        "Set the egg and cheese between the toasted muffin halves and serve warm.",
      ],
      flavor:
        "A simple hot breakfast sandwich made only from the three foods the user said they have. Optional seasonings are not silently added.",
    },
    "aussie fitness honey bbq chicken mac & cheese": {
      servings: 4,
      videoId: "2debt76u0OQ",
      sourceLabel:
        "Aussie Fitness · creator-published high-protein meal-prep recipe",
      sourceUrl: "https://www.youtube.com/watch?v=2debt76u0OQ",
      prepMinutes: 15,
      cookMinutes: 25,
      caloriesEstimate: 587,
      proteinEstimate: 59,
      ingredients: [
        "700 grams diced raw chicken breast",
        "1 teaspoon salt",
        "1 teaspoon onion powder",
        "1 teaspoon smoked paprika",
        "1 teaspoon garlic powder",
        "1 teaspoon olive oil",
        "25 grams honey",
        "85 grams reduced-sugar or sugar-free BBQ sauce",
        "320 grams uncooked macaroni pasta",
        "340 milliliters fat-free evaporated milk",
        "80 grams light cream cheese",
        "1½ teaspoons chicken stock powder",
        "100 grams grated light cheddar cheese",
      ],
      cookingGuides: [
        "Cook chicken over medium-high heat for about 4 minutes per side, continuing until the center reaches 165°F (74°C).",
        "Boil the macaroni according to its package timing; reserve a splash of cooking water before draining if the cheese sauce needs loosening.",
      ],
      instructions: [
        "Combine the diced chicken with the salt, onion powder, smoked paprika, garlic powder, and olive oil until evenly coated.",
        "Cook the chicken over medium-high heat for roughly 4 minutes per side, or until every piece reaches 165°F (74°C). Remove the pan from the heat.",
        "Add the honey and BBQ sauce to the cooked chicken and toss until every piece is glazed.",
        "Boil the macaroni according to the package directions, then drain it.",
        "In a separate pan over medium heat, stir together the evaporated milk, light cream cheese, chicken stock powder, and grated cheddar until completely smooth.",
        "Fold the drained macaroni through the cheese sauce, then divide the pasta and glazed chicken evenly among 4 meal-prep containers. Add a small splash of milk before reheating to restore the creamy texture.",
      ],
      flavor:
        "Smoky paprika, honey-BBQ chicken, and a light but creamy cheddar sauce follow the creator's exact published dish. Per serving, the creator reports approximately 587 calories, 59g protein, 67.5g carbohydrate, and 9g fat.",
    },
    "usda berry medley and quinoa breakfast bake": {
      servings: 6,
      videoId: "6sPQaYho6Nc",
      sourceLabel:
        "Official USDA Food and Nutrition Service standardized recipe video",
      sourceUrl:
        "https://www.fns.usda.gov/tn/cacfp/cooking-video/berry-medley-quinoa-breakfast-bake-ages-6-18",
      prepMinutes: 10,
      cookMinutes: 30,
      caloriesEstimate: 318,
      proteinEstimate: 10,
      ingredients: [
        "Nonstick cooking spray",
        "½ cup dry quinoa, rinsed",
        "1 cup dry rolled oats (not quick)",
        "¼ cup packed brown sugar",
        "½ teaspoon ground cinnamon",
        "¼ teaspoon table salt",
        "2½ cups low-fat 1% milk",
        "½ teaspoon vanilla extract",
        "6 cups frozen unsweetened blueberries, blackberries, and raspberries",
      ],
      cookingGuides: [
        "Bake at 400°F for 25–30 minutes, until the quinoa is cooked.",
        "Heat to at least 140°F for 15 seconds, then rest 5 minutes.",
      ],
      instructions: [
        "Heat the oven to 400°F and coat an 8-inch square baking dish with nonstick spray.",
        "Combine the rinsed quinoa, oats, brown sugar, cinnamon, salt, milk, vanilla, and frozen berries.",
        "Pour the mixture into the prepared baking dish.",
        "Bake for 25–30 minutes, until the quinoa is cooked and the center reaches at least 140°F.",
        "Stir carefully, rest for 5 minutes, and divide into 6 portions. Serve warm or chill at 40°F or lower.",
      ],
      flavor:
        "Cinnamon, vanilla, and mixed berries create the exact warm breakfast bake demonstrated in the USDA video.",
    },
    "usda cheesy bean tostadas": {
      servings: 6,
      videoId: "2HFDipwwJvk",
      sourceLabel:
        "Official USDA Food and Nutrition Service standardized recipe video",
      sourceUrl:
        "https://www.fns.usda.gov/tn/cacfp/cooking-video/cheesy-bean-tostada-ages-6-18",
      prepMinutes: 5,
      cookMinutes: 7,
      caloriesEstimate: 167,
      proteinEstimate: 9,
      ingredients: [
        "1½ cups fat-free low-sodium refried beans",
        "12 corn tortillas (at least ½ ounce each)",
        "¾ cup shredded reduced-fat cheddar cheese",
      ],
      cookingGuides: [
        "Bake at 400°F for 7 minutes, until the cheese melts.",
        "Heat to at least 140°F for 15 seconds and serve immediately.",
      ],
      instructions: [
        "Heat the oven to 400°F and arrange the tortillas on 2 ungreased baking sheets.",
        "Spread 2 tablespoons refried beans over each tortilla.",
        "Sprinkle 1 tablespoon shredded cheddar evenly over the beans on each tortilla.",
        "Bake for 7 minutes, until the cheese melts and the tostadas reach at least 140°F.",
        "Serve 2 tostadas per person for 6 total servings.",
      ],
      flavor:
        "Creamy beans and melted cheddar make the simple three-ingredient tostadas shown in the matching USDA demonstration.",
    },
    "usda ground turkey wraps or pinwheels": {
      servings: 6,
      videoId: "_wS7POiLcxI",
      sourceLabel:
        "Official USDA Food and Nutrition Service standardized recipe video",
      sourceUrl:
        "https://www.fns.usda.gov/tn/cacfp/cooking-video/ground-turkey-wraps-ages-6-18",
      prepMinutes: 25,
      cookMinutes: 12,
      caloriesEstimate: 332,
      proteinEstimate: 25,
      ingredients: [
        "13 ounces 93% lean ground turkey, thawed",
        "2 cups frozen green peas, thawed and drained",
        "¾ cup shredded reduced-fat cheddar cheese",
        "1½ cups fresh shredded carrots",
        "¾ cup fat-free ranch dressing",
        "6 whole-wheat 10-inch tortillas",
      ],
      cookingGuides: [
        "Brown the turkey over medium-high heat for about 10 minutes, until it reaches 165°F for 15 seconds.",
        "Serve immediately or keep the finished wraps at 140°F or higher.",
      ],
      instructions: [
        "Brown the ground turkey in a small skillet over medium-high heat for about 10 minutes, until it reaches 165°F. Cool for 5 minutes.",
        "Stack the tortillas with damp paper towels between them, cover with another damp towel, and microwave for 30 seconds.",
        "Combine the peas, cooked turkey, cheese, carrots, and ranch dressing.",
        "Place ¾ cup filling in the center of each tortilla and roll tightly.",
        "Cut each wrap into pinwheels or halves and serve one wrap per person.",
      ],
      flavor:
        "Savory turkey, cheddar, ranch, peas, and carrots follow the colorful filling demonstrated in the exact USDA video.",
    },
    "usda baked carrot fries with yogurt-sunflower seed butter dip": {
      servings: 6,
      videoId: "OJbdeH9V4E8",
      sourceLabel:
        "Official USDA Food and Nutrition Service standardized recipe video",
      sourceUrl:
        "https://www.nutrition.gov/recipes/baked-carrot-fries-yogurt-sunflower-seed-butter-dip",
      prepMinutes: 5,
      cookMinutes: 20,
      caloriesEstimate: 206,
      proteinEstimate: 9,
      ingredients: [
        "1⅝ cups nonfat plain Greek yogurt",
        "⅜ cup sunflower seed butter",
        "6 cups fresh baby carrots (about 1 pound 10 ounces)",
        "¼ teaspoon table salt",
        "2¼ teaspoons canola oil",
      ],
      cookingGuides: [
        "Bake at 400°F for 20 minutes, until lightly browned on the bottom.",
        "Heat carrots to at least 140°F for 15 seconds; keep the dip at 40°F or lower.",
      ],
      instructions: [
        "Heat the oven to 400°F.",
        "Mix the yogurt and sunflower seed butter until smooth, then refrigerate the dip at 40°F or lower.",
        "Toss the carrots with the salt and canola oil.",
        "Spread the carrots in one layer on a baking sheet and bake for 20 minutes, until lightly browned on the bottom.",
        "Serve each of 6 portions with ¾ cup carrot fries and ⅓ cup dip.",
      ],
      flavor:
        "Roasting sweetens the carrots while sunflower seed butter makes the cool yogurt dip savory and nutty, following the matching USDA demonstration.",
    },
    "usda fresh veggie wraps": {
      servings: 6,
      videoId: "fPDIYFPAIz0",
      sourceLabel:
        "Official USDA Food and Nutrition Service standardized recipe video",
      sourceUrl:
        "https://www.fns.usda.gov/tn/cacfp/cooking-video/fresh-veggie-wraps-ages-6-18",
      prepMinutes: 20,
      cookMinutes: 0,
      caloriesEstimate: 149,
      proteinEstimate: 6,
      ingredients: [
        "¼ cup low-sodium canned diced tomatoes, drained",
        "2 tablespoons reduced-fat cream cheese",
        "6 whole-wheat 8-inch tortillas",
        "3 cups fresh chopped romaine lettuce",
        "1 cup plus 2 tablespoons fresh red bell pepper strips",
        "2¼ cups fresh unpeeled cucumber slices",
      ],
      cookingGuides: [
        "No cooking is required.",
        "Serve immediately or keep every component at 40°F or lower.",
      ],
      instructions: [
        "Wash the fresh vegetables under running water and prepare them as listed.",
        "Mash the drained tomatoes and cream cheese together with a fork.",
        "Spread 1 tablespoon tomato-cream cheese mixture down the middle of each tortilla.",
        "Top each with ½ cup romaine, 3 tablespoons bell pepper, and 6 tablespoons cucumber.",
        "Roll into an open wrap, place seam-side down, cut in half, and serve 2 halves per person.",
      ],
      flavor:
        "Tomato blended into cream cheese gives the crisp vegetables a light, savory spread exactly as demonstrated in the USDA recipe.",
    },
    "oven-baked pancakes with spiced pears": {
      servings: 6,
      videoId: "HmrapiLS9mQ",
      sourceLabel: "Official USDA Food and Nutrition Service recipe video",
      sourceUrl: "https://www.youtube.com/watch?v=HmrapiLS9mQ",
      prepMinutes: 10,
      cookMinutes: 52,
      caloriesEstimate: 177,
      proteinEstimate: 4,
      ingredients: [
        "½ cup whole-wheat pancake mix",
        "½ cup water",
        "4 cups plus 1 tablespoon canned diced pears in extra-light syrup, divided",
        "1 tablespoon cornstarch",
        "1 teaspoon pumpkin pie spice",
        "½ teaspoon vanilla extract",
      ],
      cookingGuides: [
        "Bake the pancake at 375°F for about 35 minutes, until cooked through.",
        "Cook the pear sauce until it thickens; stir frequently so it stays smooth.",
      ],
      instructions: [
        "Heat the oven to 375°F and lightly coat a baking dish with cooking spray.",
        "Whisk the pancake mix and water just until combined. Pour into the prepared dish and bake about 35 minutes.",
        "Drain the pears, reserving the liquid. Mix 1 tablespoon reserved liquid with the cornstarch until smooth.",
        "Warm the pears, remaining reserved liquid, pumpkin pie spice, and vanilla in a saucepan. Stir in the cornstarch mixture and cook until thickened.",
        "Cut the baked pancake into 6 portions and spoon the warm spiced pears over each serving.",
      ],
      flavor:
        "Warm pumpkin pie spice and vanilla give the pears a cozy flavor without needing extra sugar. This recipe follows the matching USDA demonstration.",
    },
    "usda baked tofu bites": {
      servings: 6,
      videoId: "I2Xps9v0xBo",
      sourceLabel:
        "Official USDA Food and Nutrition Service audio-described recipe video",
      sourceUrl:
        "https://www.fns.usda.gov/tn/cacfp/cooking-video/baked-tofu-bites-ages-6-18",
      prepMinutes: 80,
      cookMinutes: 15,
      caloriesEstimate: 178,
      proteinEstimate: 11,
      ingredients: [
        "Nonstick cooking spray",
        "27 ounces firm tofu, drained and cut into ½-inch cubes",
        "3 tablespoons hoisin sauce",
        "3 tablespoons low-sodium soy sauce",
        "4 teaspoons water",
        "⅔ cup whole-wheat flour",
        "⅓ cup whole-grain cornmeal",
        "⅜ teaspoon dry mustard",
        "⅜ teaspoon garlic powder",
      ],
      cookingGuides: [
        "Marinate the tofu for 1 hour before coating.",
        "Bake at 400°F for 15 minutes, until the tofu reaches at least 140°F.",
      ],
      instructions: [
        "Heat the oven to 400°F and coat a sheet pan with nonstick cooking spray.",
        "Whisk the hoisin sauce, soy sauce, and water. Gently toss with the tofu, cover, and refrigerate for 1 hour.",
        "Combine the flour, cornmeal, dry mustard, and garlic powder in a shallow pan.",
        "Lift the tofu from the marinade, coat each piece in the flour mixture, and arrange in a single layer on the sheet pan.",
        "Bake for 15 minutes, checking that the tofu reaches at least 140°F. Divide into 6 servings.",
      ],
      flavor:
        "Hoisin, low-sodium soy sauce, mustard, and garlic create the savory glaze shown in the matching USDA recipe video.",
    },
    "usda baked tilapia fish fillets": {
      servings: 6,
      videoId: "KcT9niQFMz4",
      sourceLabel: "Official USDA Food and Nutrition Service recipe video",
      sourceUrl: "https://www.youtube.com/watch?v=KcT9niQFMz4",
      prepMinutes: 15,
      cookMinutes: 15,
      caloriesEstimate: 102,
      proteinEstimate: 16,
      ingredients: [
        "Nonstick cooking spray",
        "1 pound 2 ounces tilapia fillets, thawed (about 3 ounces each)",
        "⅓ cup seasoned whole-wheat breadcrumbs",
        "1¼ teaspoons dried Herbs de Provence seasoning blend",
        "1 tablespoon plus 1 teaspoon reduced-fat mayonnaise",
      ],
      cookingGuides: [
        "Bake at 400°F for about 15 minutes.",
        "Fish must reach 145°F and flake easily with a fork.",
      ],
      instructions: [
        "Heat the oven to 400°F and coat a baking pan with nonstick cooking spray.",
        "Place the tilapia fillets in one layer on the prepared pan.",
        "Spread a thin, even layer of reduced-fat mayonnaise over each fillet.",
        "Combine the breadcrumbs and Herbs de Provence, then press the mixture gently onto the top of each fillet.",
        "Bake about 15 minutes, until the thickest part reaches 145°F. Divide into 6 servings.",
      ],
      flavor:
        "Herbs de Provence season the crisp breadcrumb topping in the matching USDA demonstration.",
    },
  };
  const liveVideoRecipes: typeof verifiedVideoRecipes = Object.fromEntries(
    availableRemoteRecipes.map((recipe) => [
      recipe.title.toLowerCase(),
      {
        servings: recipe.servings || 0,
        videoId: recipe.videoId,
        sourceLabel: recipe.creator
          ? `${recipe.creator} · publicly published creator recipe and exact video`
          : `${recipe.cuisine} ${recipe.category} recipe · exact provider video`,
        sourceUrl: recipe.sourceUrl || recipe.videoUrl,
        prepMinutes: 0,
        cookMinutes: 0,
        caloriesEstimate: recipe.calories || 0,
        proteinEstimate: recipe.protein || 0,
        ingredients: recipe.ingredients,
        cookingGuides: [
          "Follow the exact cooking times, temperatures, and doneness checks stated in the video and written method.",
        ],
        instructions: recipe.instructions,
        flavor: `This ${recipe.cuisine} recipe keeps the ingredients, method, and matching demonstration together. Seasoning is included only when it appears in the source recipe.${recipe.protein ? ` Published macros: about ${recipe.calories || "—"} calories, ${recipe.protein}g protein${recipe.carbs ? `, ${recipe.carbs}g carbohydrate` : ""}${recipe.fat ? `, and ${recipe.fat}g fat` : ""} per serving.` : ""}`,
      },
    ]),
  );
  const simpleRecipe = (
    ingredients: string[],
    instructions: string[],
    prepMinutes: number,
    cookMinutes: number,
    caloriesEstimate: number,
    proteinEstimate: number,
    videoId = "",
    imageUrl = "",
  ) => ({
    servings: 1,
    videoId,
    imageUrl,
    sourceLabel: videoId
      ? "Matching public cooking demonstration"
      : "FlowHF simple kitchen recipe",
    sourceUrl: videoId ? `https://www.youtube.com/watch?v=${videoId}` : "",
    prepMinutes,
    cookMinutes,
    caloriesEstimate,
    proteinEstimate,
    ingredients,
    cookingGuides: [
      "Cook poultry to 165°F, ground beef to 160°F, fish to 145°F, and egg dishes to 160°F.",
    ],
    instructions,
    flavor:
      "A straightforward, complete meal made only from the kitchen staples you listed. Add seasoning only if you selected it or already have it.",
  });
  const simpleRecipeCatalog = {
    "egg & cheese english muffin breakfast sandwich": simpleRecipe(
      ["1 English muffin, split", "1 large egg", "1 slice or 1 ounce cheese"],
      [
        "Toast the English muffin until the cut sides are lightly crisp.",
        "Cook the egg in a nonstick skillet over medium-low heat for 3–4 minutes, flipping once, until fully set.",
        "Place the cheese on the hot egg for 30 seconds so it softens.",
        "Stack the egg and cheese inside the muffin and serve warm.",
      ],
      5,
      6,
      310,
      18,
      "hH7OJsKc6rY",
    ),
    "simple chicken & rice bowl": simpleRecipe(
      ["4 ounces chicken", "¾ cup cooked rice"],
      [
        "Cook the rice according to its package; keep it covered while the chicken cooks.",
        "Cut the chicken into even pieces and cook in a skillet over medium heat for 7–10 minutes, turning until browned and 165°F.",
        "Spoon the rice into a bowl and place the cooked chicken on top.",
        "Add only a confirmed sauce or seasoning, if desired, and serve hot.",
      ],
      5,
      20,
      370,
      39,
      "",
      "/recipe-visuals/simple-chicken-rice.png",
    ),
    "simple tuna sandwich or wrap": simpleRecipe(
      ["1 drained 5-ounce can tuna", "2 slices bread or 1 wrap"],
      [
        "Drain the tuna thoroughly and flake it with a fork.",
        "Mix in one tablespoon of a confirmed dressing only if it is in your kitchen; otherwise leave the tuna plain.",
        "Spread the tuna evenly over one bread slice or down the center of the wrap.",
        "Close the sandwich, or fold and roll the wrap, then cut and serve.",
      ],
      5,
      0,
      330,
      33,
    ),
    "simple beans & rice bowl": simpleRecipe(
      ["¾ cup cooked or drained canned beans", "¾ cup cooked rice"],
      [
        "Cook the rice according to the package until tender.",
        "Rinse canned beans, then warm them in a small saucepan for 3–5 minutes; cook dried beans fully before beginning.",
        "Spoon the rice into a bowl and add the hot beans.",
        "Season only with confirmed pantry ingredients and serve.",
      ],
      5,
      20,
      390,
      15,
      "",
      "/recipe-visuals/simple-beans-rice.png",
    ),
    "eggs on toast": simpleRecipe(
      ["2 large eggs", "2 slices bread"],
      [
        "Toast the bread to your preferred crispness.",
        "Cook the eggs in a nonstick skillet over medium-low heat until the whites and yolks are set.",
        "Place one egg on each toast slice.",
        "Serve immediately, adding only confirmed seasonings.",
      ],
      3,
      6,
      324,
      20,
      "",
      "/recipe-visuals/eggs-on-toast.png",
    ),
    "fruit oatmeal bowl": simpleRecipe(
      ["½ cup dry oats", "1 cup named fruit", "1 cup water"],
      [
        "Combine the oats and water in a small saucepan.",
        "Simmer for 5 minutes, stirring often, until thick and tender.",
        "Chop the fruit when needed and spoon it over the oatmeal.",
        "Serve warm; do not add sweetener unless it was listed in your kitchen.",
      ],
      5,
      5,
      255,
      6,
    ),
    "yogurt & fruit bowl": simpleRecipe(
      ["¾ cup yogurt", "1 cup named fruit"],
      [
        "Spoon the yogurt into a serving bowl.",
        "Wash and cut the fruit into bite-size pieces when needed.",
        "Arrange the fruit over the yogurt.",
        "Serve cold immediately, or cover and refrigerate for up to one day.",
      ],
      5,
      0,
      220,
      15,
    ),
    "simple pasta with tomato sauce": simpleRecipe(
      ["2 ounces dry pasta", "½ cup tomato sauce"],
      [
        "Bring a pot of water to a boil and cook the pasta according to its package, usually 8–12 minutes.",
        "Warm the tomato sauce in a small saucepan over medium-low heat for 4–5 minutes.",
        "Drain the pasta, return it to the pot, and fold in the hot sauce.",
        "Serve once evenly coated and steaming hot.",
      ],
      3,
      15,
      310,
      10,
      "",
      "/recipe-visuals/pasta-tomato-sauce.png",
    ),
    "simple cheese quesadilla": simpleRecipe(
      ["1 tortilla", "1 ounce shredded or sliced cheese"],
      [
        "Place the tortilla in a dry skillet over medium-low heat.",
        "Spread the cheese over one half and fold the other half over it.",
        "Cook for 2–3 minutes per side until golden and the cheese is melted.",
        "Rest for 1 minute, cut into wedges, and serve.",
      ],
      3,
      6,
      250,
      11,
      "",
      "/recipe-visuals/cheese-quesadilla.png",
    ),
    "simple grilled cheese sandwich": simpleRecipe(
      ["2 slices bread", "1½ ounces cheese"],
      [
        "Place the cheese evenly between the bread slices.",
        "Warm a nonstick skillet over medium-low heat and add the sandwich.",
        "Cook 3–4 minutes per side, pressing gently, until golden and melted throughout.",
        "Rest for 1 minute before cutting.",
      ],
      3,
      8,
      360,
      16,
      "",
      "/recipe-visuals/grilled-cheese.png",
    ),
    "ground turkey or beef rice bowl": simpleRecipe(
      ["4 ounces ground turkey or ground beef", "¾ cup cooked rice"],
      [
        "Cook the rice according to its package and keep it covered.",
        "Crumble the ground meat into a skillet over medium heat and cook 7–10 minutes, stirring until no pink remains; turkey must reach 165°F and beef 160°F.",
        "Drain excess fat when needed.",
        "Spoon the meat over the rice and add only confirmed seasoning or sauce.",
      ],
      5,
      20,
      430,
      31,
    ),
    "simple chicken & vegetable plate": simpleRecipe(
      ["4 ounces chicken", "1 cup named vegetables"],
      [
        "Cut the chicken and vegetables into evenly sized pieces.",
        "Cook the chicken in a skillet over medium heat for 6–8 minutes.",
        "Add the vegetables and cook 4–6 minutes more, stirring, until tender and the chicken reaches 165°F.",
        "Rest for 2 minutes and serve together.",
      ],
      7,
      15,
      260,
      36,
    ),
  };
  const userRecipeCatalog = Object.fromEntries(
    (data.userRecipes || []).map((recipe) => [
      recipe.title.toLowerCase(),
      {
        servings: recipe.servings,
        videoId: "",
        imageUrl: recipe.image || "",
        sourceLabel: "My Recipes",
        sourceUrl: "",
        prepMinutes: recipe.prepMinutes,
        cookMinutes: recipe.cookMinutes,
        caloriesEstimate: recipe.calories,
        proteinEstimate: recipe.protein,
        ingredients: recipe.ingredients,
        cookingGuides: recipe.cookMinutes
          ? [
              "Follow the saved cooking temperatures and doneness cues in the method.",
            ]
          : [],
        instructions: recipe.instructions,
        flavor: `Your saved ${recipe.diet} recipe. Estimated per serving: ${recipe.calories || "—"} calories, ${recipe.protein || "—"}g protein, ${recipe.carbs || "—"}g carbohydrate, and ${recipe.fat || "—"}g fat.`,
      },
    ]),
  );
  const recipeCatalog: Partial<Record<string, RecipeCardData>> = {
    ...verifiedVideoRecipes,
    ...simpleRecipeCatalog,
    ...liveVideoRecipes,
    ...userRecipeCatalog,
  };
  const exactRecipePhoto = (meal: string, provided = "") => {
    if (provided) return provided;
    const title = meal.toLowerCase();
    const kitchen = pantryItems.join(" ").toLowerCase();
    if (
      title === "simple tuna sandwich or wrap" &&
      /bread|sandwich loaf/.test(kitchen)
    )
      return "/recipe-visuals/simple-tuna-sandwich.png";
    if (title === "fruit oatmeal bowl" && /banana/.test(kitchen))
      return "/recipe-visuals/banana-oatmeal.png";
    if (title === "yogurt & fruit bowl" && /strawberr/.test(kitchen))
      return "/recipe-visuals/strawberry-yogurt.png";
    if (
      title === "ground turkey or beef rice bowl" &&
      /ground turkey/.test(kitchen)
    )
      return "/recipe-visuals/ground-turkey-rice.png";
    if (
      title === "simple chicken & vegetable plate" &&
      /broccoli/.test(kitchen)
    )
      return "/recipe-visuals/chicken-broccoli.png";
    return "";
  };
  const recipeForRaw = (meal: string, recipeId?: string) => {
    const exactSource = recipeId
      ? (data.userRecipes || []).find((item) => item.id === recipeId) || availableRemoteRecipes.find((item) => item.id === recipeId)
      : (data.userRecipes || []).find((item) => item.title.toLowerCase() === meal.toLowerCase()) || availableRemoteRecipes.find((item) => item.title.toLowerCase() === meal.toLowerCase());
    const verified: RecipeCardData | undefined = exactSource ? {
      ingredients: exactSource.ingredients, instructions: exactSource.instructions,
      cookingGuides: [], servings: exactSource.servings || 0,
      prepMinutes: "prepMinutes" in exactSource ? exactSource.prepMinutes ?? 0 : 0,
      cookMinutes: "cookMinutes" in exactSource ? exactSource.cookMinutes ?? 0 : 0,
      caloriesEstimate: exactSource.calories || 0, proteinEstimate: exactSource.protein || 0,
      flavor: "Follow this saved recipe’s exact ingredients and method. Unavailable timing or nutrition has not been verified.",
      videoId: "videoId" in exactSource ? exactSource.videoId : "", imageUrl: exactSource.image,
      sourceLabel: exactSource.creator || ("diet" in exactSource ? "My Recipes" : "Published recipe source"),
      sourceUrl: exactSource.sourceUrl || "",
    } : recipeCatalog[meal.toLowerCase()];
    if (verified) {
      const suppliedPhoto =
        "imageUrl" in verified && typeof verified.imageUrl === "string"
          ? verified.imageUrl
          : "";
      return {
        ...verified,
        imageUrl: exactRecipePhoto(meal, suppliedPhoto),
        videoUrl: verified.videoId
          ? `https://www.youtube-nocookie.com/embed/${verified.videoId}`
          : "",
        verifiedVideo: !!verified.videoId,
      };
    }
    const allowedRecipeItems = [
      ...pantryItems,
      ...(allVideoMealOptions.find((option) => option.title.toLowerCase() === meal.toLowerCase())?.required || []),
    ];
    const normalized = (value: string) =>
      value
        .toLowerCase()
        .replace(/[^a-z0-9 ]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    const mealWords = new Set(normalized(meal).split(" "));
    const used = allowedRecipeItems.filter((item) => {
      const clean = normalized(item);
      return (
        normalized(meal).includes(clean) ||
        clean
          .split(" ")
          .every(
            (word) =>
              mealWords.has(word) || mealWords.has(word.replace(/s$/, "")),
          )
      );
    });
    const lower = meal.toLowerCase();
    if (/ninja creami/.test(lower)) {
      const fruit = pantryFruits[0] || "fruit",
        base = pantryBy(/yogurt|milk/)[0] || "yogurt";
      return {
        ingredients: [`1 cup ${base}`, `1 cup ${fruit}`],
        prepMinutes: 8,
        cookMinutes: 0,
        instructions: [
          `Blend the ${base} and ${fruit} until completely smooth; use only a confirmed sweetener if desired.`,
          `Pour into the Ninja Creami pint without passing the maximum-fill line. Level the top.`,
          `Freeze the pint on a flat surface for at least 24 hours, with the lid off until solid and then covered.`,
          `Install the frozen pint according to the Ninja Creami manual and run Lite Ice Cream for a yogurt or milk base.`,
          `If crumbly, add 1 tablespoon of the listed milk or yogurt and Re-Spin once. Serve immediately.`,
        ],
        cookingGuides: [
          "Freeze the pint completely solid for at least 24 hours.",
          "Follow the exact assembly and blade-safety directions for your Ninja Creami model.",
        ],
        caloriesEstimate: 220,
        proteinEstimate: /greek|protein/i.test(base) ? 20 : 10,
        flavor:
          "A cold, creamy sweet treat made only from the fruit and dairy or plant base you listed.",
        servings: 1,
        imageUrl: "",
        videoUrl: "",
        verifiedVideo: false as const,
        sourceLabel: "FlowHF appliance-matched recipe",
        sourceUrl: "",
      };
    }
    if (/instant pot|pressure cooker/.test(lower)) {
      return {
        ingredients: [
          "4 ounces boneless chicken breast",
          "¾ cup rinsed white rice",
          "1 cup water",
        ],
        prepMinutes: 8,
        cookMinutes: 24,
        instructions: [
          "Add the rinsed white rice and water to the Instant Pot. Place the chicken breast on top without stirring it into the bottom.",
          "Lock the lid, set the valve to Sealing, and pressure-cook on High for 8 minutes.",
          "Allow a 10-minute natural release, then carefully release remaining pressure according to the appliance manual.",
          "Confirm the thickest part of the chicken reaches 165°F. Add more cooking time if needed.",
          "Fluff the rice, slice the chicken, and season only with confirmed ingredients.",
        ],
        cookingGuides: [
          "Never fill above the appliance maximum line.",
          "Keep hands and face away from the steam valve during release.",
        ],
        caloriesEstimate: 390,
        proteinEstimate: 36,
        flavor:
          "Tender chicken and fluffy rice in a one-pot method matched to the pressure cooker you selected.",
        servings: 1,
        imageUrl: "",
        videoUrl: "",
        verifiedVideo: false as const,
        sourceLabel: "FlowHF appliance-matched recipe",
        sourceUrl: "",
      };
    }
    const requestedStyle =
      selectedFlavorStyles[
        Math.abs(meal.length + planVersion) %
          Math.max(1, selectedFlavorStyles.length)
      ];
    const flavorStyle =
      /taco/i.test(meal) && selectedFlavorStyles.includes("Mexican inspired")
        ? "Mexican inspired"
        : requestedStyle;
    const flavorProfiles: Record<string, string> = {
      "Southern & soul-food inspired":
        "For 1 serving, combine ½ tsp smoked paprika, ¼ tsp garlic powder, ¼ tsp onion powder, ⅛ tsp dried thyme, ⅛ tsp black pepper, and up to ⅛ tsp salt. Season the protein before cooking; finish vegetables with 1 tsp lemon juice or vinegar for brightness.",
      "Mexican inspired":
        "For 1 serving, combine ½ tsp chili powder, ¼ tsp ground cumin, ¼ tsp dried oregano, ¼ tsp garlic powder, and up to ⅛ tsp salt. Toast the blend in the pan for 20 seconds, then finish with 1–2 tsp lime juice.",
      "Caribbean inspired":
        "For 1 serving, combine ¼ tsp dried thyme, ¼ tsp paprika, ¼ tsp garlic powder, a small pinch of ground allspice, black pepper, and up to ⅛ tsp salt. Rub on before cooking and finish with 1–2 tsp lime juice.",
      "Mediterranean inspired":
        "For 1 serving, combine ½ tsp dried oregano, ¼ tsp garlic powder, ⅛ tsp black pepper, and up to ⅛ tsp salt. Add before cooking, then finish with 1–2 tsp lemon juice and fresh herbs if available.",
      "Cajun & Creole inspired":
        "For 1 serving, combine ½ tsp paprika, ¼ tsp garlic powder, ¼ tsp onion powder, ⅛ tsp dried thyme, ⅛ tsp black pepper, and cayenne to taste. Add before browning; use up to ⅛ tsp salt only after tasting.",
      "East Asian inspired":
        "For 1 serving, mix 1 tsp low-sodium soy sauce, 1 tsp rice vinegar, ¼ tsp ground ginger, and ¼ tsp garlic powder. Add during the final 2 minutes of cooking so it glazes without burning.",
    };
    const suggestedFlavor =
      prefs.seasons === false && !prefs.learnSpices
        ? "No seasoning added. Cook it plainly and use only ingredients you confirmed."
        : flavorStyle && flavorProfiles[flavorStyle]
          ? `${flavorStyle}: ${flavorProfiles[flavorStyle]}`
          : prefs.learnSpices
            ? "Beginner all-purpose flavor: for 1 serving use ¼ tsp smoked paprika, ¼ tsp garlic powder, ⅛ tsp onion powder, a pinch of black pepper, and up to ⅛ tsp salt. Mix first, add before cooking, then taste before adding more."
            : "Season to taste with ingredients from your kitchen. Start with ¼ teaspoon total seasoning per serving, cook, taste, and increase in ⅛-teaspoon steps.";
    const flavor = validateRecipe({ flavor: suggestedFlavor }, restrictionProfileFromState(prefs)).allowed
      ? suggestedFlavor
      : "Use only the recipe’s named, permitted ingredients. A suggested flavor blend was omitted because it needs restriction review.";
    const findAllowed = (pattern: RegExp) =>
      allowedRecipeItems.find((item) => pattern.test(item));
    const dishIngredients =
      prefs.pantryOnly === true
        ? []
        : [
            /oat|pancake/.test(lower) ? findAllowed(/oat/i) : undefined,
            /wrap|taco/.test(lower) ? findAllowed(/wrap/i) : undefined,
            /smoothie|yogurt|oat|pancake/.test(lower)
              ? findAllowed(/fruit|berries|apple|banana|mango|peach|grape/i)
              : undefined,
            /smoothie|yogurt|creamy|dip/.test(lower)
              ? findAllowed(/yogurt/i)
              : undefined,
            /breakfast|pancake|meatloaf/.test(lower)
              ? findAllowed(/egg/i)
              : undefined,
            /soup|slow-simmered/.test(lower)
              ? findAllowed(/broth/i)
              : undefined,
          ].filter((item): item is string => !!item);
    const fallbackIngredients =
      used.length || dishIngredients.length
        ? []
        : allowedRecipeItems.slice(0, Math.min(3, allowedRecipeItems.length));
    const ingredients = [
      ...new Set([...used, ...dishIngredients, ...fallbackIngredients]),
    ].slice(0, 5);
    const amountFor = (item: string) => {
      if (
        /chicken|turkey|beef|pork|lamb|bison|fish|salmon|tuna|shrimp|cod|tilapia|sardine|crab|scallop|tofu|tempeh|seitan|edamame|tvp|soy curl|plant-based/i.test(
          item,
        )
      )
        return `4 oz ${item}`;
      if (/egg/i.test(item)) return `2 ${item}`;
      if (/english muffin|bagel|bun/i.test(item)) return `1 ${item}`;
      if (/bread|toast/i.test(item)) return `2 slices ${item}`;
      if (/tortilla|wrap|pita/i.test(item)) return `1 ${item}`;
      if (/oat/i.test(item) && /pancake/i.test(meal))
        return `½ cup finely ground ${item}`;
      if (
        /oat/i.test(item) &&
        /overnight|oatmeal|protein oats|oat breakfast/i.test(meal)
      )
        return `½ cup dry ${item}`;
      if (/rice|pasta|quinoa|potato|noodle|couscous/i.test(item))
        return `¾ cup cooked ${item}`;
      if (/yogurt|cottage cheese|beans|lentil/i.test(item))
        return `¾ cup ${item}`;
      if (/cheese/i.test(item)) return `1 oz ${item}`;
      if (/sauce|ranch|barbecue|pesto|salsa|oil/i.test(item))
        return `1 tablespoon ${item}`;
      if (/fruit|berries|apple|banana|mango|peach|grape/i.test(item))
        return `1 cup ${item}`;
      return `1 cup chopped ${item}`;
    };
    const loaf = /meatloaf|lentil loaf/i.test(meal);
    const oven = /sheet-pan|roasted|oven-baked|one-pan/i.test(meal) || loaf;
    const simmer = /slow-simmered|soup/i.test(meal);
    const salad = /salad/i.test(meal);
    const bowl = /bowl|plate/i.test(meal) || salad;
    const smoothie = /smoothie/i.test(meal);
    const oats = /overnight oats|oatmeal|protein oats|oat breakfast bowl/i.test(
      meal,
    );
    const pancakes = /pancake/i.test(meal);
    const wrap = /wrap|taco/i.test(meal);
    const sandwich = /sandwich|grilled cheese/i.test(meal);
    const quesadilla = /quesadilla/i.test(meal);
    const omelet = /omelet/i.test(meal);
    const yogurtCup =
      /yogurt|cottage cheese/i.test(meal) &&
      !/dip|skillet|soup|meatloaf/i.test(meal);
    const loadedPotato = /loaded potato/i.test(meal);
    const skillet = /skillet|hash|scramble/i.test(meal);
    const prepMinutes = ingredients.length > 1 ? 10 : 5;
    const cookMinutes =
      smoothie || oats || yogurtCup
        ? 0
        : pancakes || omelet
          ? 12
          : loadedPotato
            ? 15
            : oven
              ? 25
              : simmer
                ? 30
                : bowl
                  ? 15
                  : 18;
    const cookingGuideFor = (item: string) => {
      if (/chicken|turkey/i.test(item))
        return `${item}: cook 6–8 minutes per side in a skillet or until the thickest part reaches 165°F; ground poultry should also reach 165°F.`;
      if (/ground beef|bison|plant-based ground/i.test(item))
        return `${item}: crumble in a skillet over medium heat for 7–10 minutes, stirring often; ground beef or bison should reach 160°F.`;
      if (/steak|beef roast|lamb/i.test(item))
        return `${item}: cook using the recipe method until it reaches your preferred safe doneness; use a food thermometer and allow a 3-minute rest.`;
      if (/pork|ham/i.test(item))
        return `${item}: cook until the center reaches 145°F, then rest for 3 minutes; reheat precooked ham to 165°F when appropriate.`;
      if (
        /salmon|tuna|shrimp|white fish|cod|tilapia|sardine|crab|scallop/i.test(
          item,
        )
      )
        return `${item}: cook about 3–5 minutes per side, depending on thickness, until opaque and 145°F; shrimp and scallops should be firm and opaque.`;
      if (/egg/i.test(item))
        return `${item}: cook 3–6 minutes, depending on the dish, until whites and yolks are set; egg mixtures should reach 160°F.`;
      if (/tofu|tempeh|seitan|soy curl|plant-based chicken/i.test(item))
        return `${item}: pat dry, cut evenly, and cook in a skillet over medium heat for 6–10 minutes, turning until hot and browned on several sides.`;
      if (/rice/i.test(item))
        return `${item}: combine 1 part rice with the package-directed amount of water, cover, and simmer about 15–20 minutes; rest covered 5 minutes before fluffing.`;
      if (/quinoa/i.test(item))
        return `${item}: rinse, combine 1 part quinoa with 2 parts water, cover, and simmer 15 minutes; rest 5 minutes.`;
      if (/pasta|noodle|couscous/i.test(item))
        return `${item}: cook in simmering water according to the package, usually 8–12 minutes, then drain when tender.`;
      if (/potato/i.test(item))
        return `${item}: pierce and microwave 5–8 minutes, turning once, or roast at 400°F for 25–35 minutes, until easily pierced with a fork.`;
      if (/lentil|split pea|beans/i.test(item))
        return `${item}: simmer in water until tender—about 20–30 minutes for lentils or split peas and 45–90 minutes for soaked dried beans. Canned beans only need 3–5 minutes of reheating.`;
      return "";
    };
    const cookingGuides = [
      ...new Set(ingredients.map(cookingGuideFor).filter(Boolean)),
    ];
    const instructions = smoothie
      ? [
          `Add ${ingredients.map(amountFor).join(", ")} to a blender, placing softer ingredients closest to the blade.`,
          "Add ¼ cup cold water at a time and blend for 30 seconds until smooth.",
          "Scrape the sides, blend again, and adjust thickness with a spoonful of water.",
          "Pour into a chilled glass and serve immediately.",
        ]
      : oats
        ? [
            `Stir ${ingredients.map(amountFor).join(", ")} together in a jar or covered bowl.`,
            "Add ½ cup water or milk only if it appears in your kitchen list, then stir until no dry oat pockets remain.",
            "Cover and refrigerate at least 6 hours so the oats soften and thicken.",
            "Stir before serving; enjoy cold or warm gently for 60–90 seconds.",
          ]
        : pancakes
          ? [
              `Mash or finely chop the fruit, then combine it with ${ingredients.map(amountFor).join(", ")} to make a thick, spoonable batter.`,
              "Heat a nonstick skillet over medium-low heat. Spoon in small pancakes so they turn easily.",
              "Cook until the edges look set and bubbles appear, about 2–3 minutes, then flip once.",
              "Cook 1–2 minutes more until the centers are set; serve warm.",
            ]
          : omelet
            ? [
                "Whisk the eggs until the whites and yolks are completely combined; prepare the cheese or other named filling separately.",
                "Warm a nonstick skillet over medium-low heat, add the eggs, and gently pull the cooked edges toward the center.",
                "When the top is barely glossy, place the named filling over one half and fold the other half over it.",
                "Cook 30–60 seconds more, then slide onto a plate. The center should be set, not browned and dry.",
              ]
            : yogurtCup
              ? [
                  `Measure only the named ingredients for this chilled dish: ${ingredients.map(amountFor).join(", ")}.`,
                  "Spoon the yogurt or cottage cheese into a bowl; keep crunchy ingredients separate until serving.",
                  "Top with the named fruit, cheese, or protein without stirring if you prefer separate textures.",
                  "Serve cold immediately, or cover and refrigerate for up to one day.",
                ]
              : loadedPotato
                ? [
                    "Pierce the potato several times and microwave 5–7 minutes, turning once, until tender throughout.",
                    "Safely cook and season the named topping while the potato rests for 2 minutes.",
                    "Split the potato, fluff the center with a fork, and spoon the topping directly into the opening.",
                    "Return to the microwave for 30–60 seconds if needed, then finish with only the named sauce or seasoning.",
                  ]
                : quesadilla
                  ? [
                      `Measure the filling for this quesadilla: ${ingredients.map(amountFor).join(", ")}.`,
                      "Place the tortilla in a dry skillet over medium-low heat and spread the filling over one half.",
                      "Fold the tortilla closed and cook 2–3 minutes per side, until crisp outside and hot throughout.",
                      "Rest for 1 minute, cut into wedges, and serve.",
                    ]
                  : sandwich
                    ? [
                        `Prepare the sandwich ingredients: ${ingredients.map(amountFor).join(", ")}.`,
                        "Safely cook any raw protein first, then toast or warm the bread if desired.",
                        "Layer the cooked filling evenly between the bread slices; add only a confirmed sauce or seasoning.",
                        "Close the sandwich, cut it in half, and serve immediately.",
                      ]
                    : wrap
                      ? [
                          `Prepare and safely cook the filling ingredients: ${ingredients.map(amountFor).join(", ")}.`,
                          "Warm the wrap for 10–15 seconds so it folds without tearing.",
                          "Layer the filling across the center, leaving a 1-inch border. Fold in the sides, then roll tightly.",
                          "For a crisp finish, place seam-side down in a dry skillet for 1–2 minutes per side.",
                        ]
                      : oven
                        ? [
                            loaf
                              ? "Heat the oven to 375°F. Combine only the named loaf ingredients gently; mash lentils first for a lentil loaf and do not overmix ground meat."
                              : "Heat the oven to 400°F. Cut the listed ingredients into even pieces so they finish together.",
                            loaf
                              ? "Shape into one small, even loaf on a lined pan; do not spread the mixture like a sheet-pan dinner."
                              : "Arrange everything in one layer, placing the longest-cooking ingredient on the pan first.",
                            loaf
                              ? "Bake until firm and safely cooked through, approximately 22–30 minutes depending on the protein."
                              : "Roast until browned and safely cooked, turning once halfway through.",
                            "Rest 3–5 minutes before slicing or serving so the juices settle.",
                          ]
                        : simmer
                          ? [
                              "Chop the listed ingredients into bite-size pieces.",
                              "Add the longest-cooking ingredient to a saucepan with ½ cup water or broth only if it is in your kitchen.",
                              "Cover and simmer gently, adding the remaining ingredients from firmest to softest.",
                              "Cook until tender and safely done. Uncover for the final 3–5 minutes if you want it thicker.",
                            ]
                          : bowl
                            ? [
                                `Prepare the components for this ${salad ? "salad" : "bowl"}: ${ingredients.map(amountFor).join(", ")}.`,
                                salad
                                  ? "Cool cooked ingredients completely, then chop everything into evenly sized bites so the greens do not wilt."
                                  : "Place the starch or vegetables in the bowl first, then arrange the protein on top.",
                                salad
                                  ? "Toss gently with one tablespoon of a confirmed dressing; do not heat after adding the greens."
                                  : "Add one tablespoon of a confirmed sauce or seasoning blend and stir from the bottom up.",
                                "Taste, adjust the seasoning in small pinches, and serve at the temperature you prefer.",
                              ]
                            : skillet
                              ? [
                                  `Chop and measure the ingredients for this skillet: ${ingredients.map(amountFor).join(", ")}.`,
                                  "Heat a skillet over medium heat. Cook the protein first, breaking it into even pieces where appropriate.",
                                  "Add firm vegetables before softer ingredients; stir every 1–2 minutes for even browning.",
                                  "Fold in the remaining ingredient, cook until everything is safely done, then rest 2 minutes before serving.",
                                ]
                              : [
                                  "Cut the listed ingredients into even, bite-size pieces.",
                                  "Warm a skillet over medium heat. Add the ingredient that takes longest to cook.",
                                  "Add the remaining ingredients one at a time, stirring between additions so everything cooks evenly.",
                                  "Cook until tender, browned, and safely done. Remove from heat and rest 2 minutes before serving.",
                                ];
    // No nutrient number is published for an algorithmic pantry combination
    // until quantities have been resolved against a reliable nutrient source.
    const proteinEstimate = 0;
    const caloriesEstimate = 0;
    return {
      ingredients: ingredients.map(amountFor),
      prepMinutes,
      cookMinutes,
      instructions,
      cookingGuides,
      caloriesEstimate,
      proteinEstimate,
      flavor,
      servings: 1,
      imageUrl: "",
      videoUrl: "",
      verifiedVideo: false as const,
      sourceLabel: "",
      sourceUrl: "",
    };
  };
  const recipeFor = (meal: string, recipeId?: string) => {
    const raw = recipeForRaw(meal, recipeId);
    const source = recipeId
      ? (data.userRecipes || []).find((item) => item.id === recipeId) || availableRemoteRecipes.find((item) => item.id === recipeId)
      : (data.userRecipes || []).find((item) => item.title.toLowerCase() === meal.toLowerCase()) || availableRemoteRecipes.find((item) => item.title.toLowerCase() === meal.toLowerCase());
    const catalog = recipeCatalog[meal.toLowerCase()];
    const sourceMetadata = source && "diet" in source && !source.imported && !source.nutritionDataSource
      ? { ...source, nutritionBasis: "per-serving", nutritionDataSource: "User-entered per-serving values; not independently verified", nutritionKnown: ["calories", "protein", "carbs", "fat"].filter(key => source[key as "calories" | "protein" | "carbs" | "fat"] > 0) }
      : source;
    const metadata = normalizeRecipeMetadata(sourceMetadata || (catalog ? { ...catalog, calories: undefined, protein: undefined } : { ingredients: raw.ingredients, servings: raw.servings }));
    return { ...raw, metadata,
      caloriesEstimate: metadata.perServing.calories ?? 0, proteinEstimate: metadata.perServing.protein ?? 0,
      prepMinutes: metadata.prepMinutes ?? 0, cookMinutes: metadata.cookMinutes ?? 0,
      verifiedVideo: metadata.videoMatches, videoUrl: metadata.videoUrl,
    };
  };
  const pantryText = pantryItems.join(" ").toLowerCase();
  const ketoRecipeTitles = new Set(["USDA Baked Tilapia Fish Fillets"]);
  const likedText = [
    ...prefs.likes,
    prefs.extrasLiked,
    ...(prefs.householdSameTastes === false ? householdMembers.map((member) => member.likes) : []),
  ]
    .join(" ")
    .toLowerCase();
  const restrictionProfile = restrictionProfileFromState(prefs);
  const fullRecipeFor = (title: string, recipeId?: string) => {
    const option = allVideoMealOptions.find((item) => item.title.toLowerCase() === title.toLowerCase());
    const source = recipeId
      ? (data.userRecipes || []).find((item) => item.id === recipeId) || availableRemoteRecipes.find((item) => item.id === recipeId)
      : (data.userRecipes || []).find((item) => item.title.toLowerCase() === title.toLowerCase()) || availableRemoteRecipes.find((item) => item.title.toLowerCase() === title.toLowerCase());
    return { ...recipeFor(title, recipeId), ...(source ? {} : recipeCatalog[title.toLowerCase()] ? reviewedCatalogPeriods(title) : {}), ...source, required: source?.required || (source ? [] : option?.required || []), allergens: source?.allergens || (source ? [] : option?.allergens || []) };
  };
  const recipeIdentity = (title: string, id?: string) => resolveRecipeIdentity(title, id, [...(data.userRecipes || []), ...availableRemoteRecipes]);
  const ketoCompatible = (option: { title: string; required: string[] }) =>
    ketoRecipeTitles.has(option.title) ||
    !option.required.some((item) =>
      /bread|flour|rice|pasta|noodle|potato|oat|quinoa|tortilla|sugar|syrup|beans|lentil|cornmeal/i.test(
        item,
      ),
    );
  const matchScore = (option: (typeof allVideoMealOptions)[number]) =>
    option.required.filter(
      (item) =>
        pantryText.includes(item.toLowerCase()) ||
        likedText.includes(item.toLowerCase()),
    ).length;
  const applianceCompatible = (option: { title: string }) => recipeApplianceCompatible({ ...fullRecipeFor(option.title), title: option.title }, selectedAppliances);
  const compatibleVideoMeals = allVideoMealOptions
    .filter(
      (option) =>
        !["ambiguous", "missing", "title-mismatch"].includes(recipeIdentity(option.title).status) &&
        validateRecipe(fullRecipeFor(option.title), restrictionProfile).allowed &&
        (!["keto", "Keto"].includes(
          String(prefs.macroApproach || prefs.dietPattern),
        ) ||
          ketoCompatible(option)) &&
        applianceCompatible(option),
    )
    .sort((a, b) => matchScore(b) - matchScore(a));
  const pantryExactVideoMeals = compatibleVideoMeals.filter((option) =>
    recipeUsesOnlyPantry(fullRecipeFor(option.title), pantryItems),
  );
  const selectedVideoMeals =
    prefs.pantryOnly === true
      ? pantryExactVideoMeals
      : compatibleVideoMeals;
  const compatibleDiscoveredRecipe = (recipe: LiveVideoRecipe) =>
    validateRecipe(recipe, restrictionProfile).allowed &&
    recipeApplianceCompatible(recipe, selectedAppliances) &&
    (!["keto", "Keto"].includes(String(prefs.macroApproach || prefs.dietPattern)) || ketoCompatible({ title: recipe.title, required: recipe.ingredientNames }));
  const safeDiscoveredRecipe = (recipe: LiveVideoRecipe) =>
    compatibleDiscoveredRecipe(recipe) && recipeCanEnterPlan(recipe);
  const compatibleRecipeSearchResults = recipeSearchResults.filter(compatibleDiscoveredRecipe);
  const safeRecipeSearchResults = recipeSearchResults.filter(safeDiscoveredRecipe);
  const safeTrendingRecipes = trendingRecipes.filter(safeDiscoveredRecipe);
  const favoriteRecipeIds = new Set(prefs.favoriteRecipeIds || []);
  const pantryIngredientKeys = new Set(pantryItems.map(ingredientKey));
  const recipePantryCoverage = (recipe: LiveVideoRecipe) => {
    const keys = [...new Set(recipe.ingredientNames.map(ingredientKey).filter(Boolean))];
    const owned = keys.filter((key) => pantryIngredientKeys.has(key)).length;
    return { owned, total: keys.length, missing: Math.max(0, keys.length - owned) };
  };
  const recipeCardFacts = (recipe: LiveVideoRecipe) => {
    const metadata = normalizeRecipeMetadata(recipe);
    const pantry = recipePantryCoverage(recipe);
    return {
      metadata,
      pantry,
      totalMinutes: metadata.totalMinutes,
      protein: metadata.perServing.protein,
      calories: metadata.perServing.calories,
    };
  };
  const toggleFavoriteRecipe = (recipe: LiveVideoRecipe) => {
    const isSaved = favoriteRecipeIds.has(recipe.id);
    const nextFavoriteRecipeIds = isSaved
      ? (prefs.favoriteRecipeIds || []).filter((id) => id !== recipe.id)
      : [...new Set([...(prefs.favoriteRecipeIds || []), recipe.id])];
    const addedRecipes = isSaved
      ? prefs.addedRecipes || []
      : [...(prefs.addedRecipes || []).filter((item) => item.id !== recipe.id), recipe];
    const next = { ...prefs, favoriteRecipeIds: nextFavoriteRecipeIds, addedRecipes };
    setPrefs(next);
    setData((current) => ({ ...current, mealPrefs: next }));
    setRecipeSearchMessage(
      isSaved
        ? `${recipe.title} was removed from saved recipes. Your meal plan was not changed.`
        : `${recipe.title} was saved to your recipe book. Your meal plan was not changed.`,
    );
  };
  const showRecipeGroceries = (recipe: LiveVideoRecipe) => {
    const completeness = recipeCompleteness(recipe);
    if (!completeness.complete) {
      setRecipeSearchMessage(`${completeness.reason} Flow will not create a grocery list from an incomplete recipe.`);
      return;
    }
    const next = {
      ...prefs,
      addedRecipes: [...(prefs.addedRecipes || []).filter((item) => item.id !== recipe.id), recipe],
      groceryScope: { kind: "recipe", recipeId: recipe.id },
    };
    setPrefs(next);
    setData((current) => ({ ...current, mealPrefs: next }));
    setShowGrocery(true);
    setActiveRecipe(null);
    setRecipeSearchMessage(`Showing only the missing groceries for ${recipe.title}. Pantry items remain excluded.`);
  };
  const visibleRecipeSearchResults = compatibleRecipeSearchResults
    .filter((recipe) => {
      const facts = recipeCardFacts(recipe);
      if (recipeResultFilter === "best")
        return recipe.matchType !== "broad" && recipeCompleteness(recipe).complete;
      if (recipeResultFilter === "quick")
        return facts.totalMinutes !== null && facts.totalMinutes <= 30;
      if (recipeResultFilter === "pantry") return facts.pantry.owned > 0;
      if (recipeResultFilter === "saved") return favoriteRecipeIds.has(recipe.id);
      return true;
    })
    .sort((a, b) => {
      const aFacts = recipeCardFacts(a), bFacts = recipeCardFacts(b);
      if (recipeResultSort === "fastest")
        return (aFacts.totalMinutes ?? Infinity) - (bFacts.totalMinutes ?? Infinity);
      if (recipeResultSort === "protein")
        return (bFacts.protein ?? -1) - (aFacts.protein ?? -1);
      const rank = { exact: 0, close: 1, broad: 2 };
      return (rank[a.matchType || "broad"] - rank[b.matchType || "broad"]) ||
        Number(recipeCompleteness(b).complete) - Number(recipeCompleteness(a).complete) ||
        bFacts.pantry.owned - aFacts.pantry.owned;
    });
  const personalizedTrend = (recipe: LiveVideoRecipe) => {
    const metadata = normalizeRecipeMetadata(recipe);
    const ingredientText = recipe.ingredientNames.join(" ").toLowerCase();
    const reasons: string[] = [`fits your ${prefs.dietPattern || "selected"} eating style`];
    let score = 0;
    const pantryMatches = pantryItems.filter((item) =>
      ingredientText.includes(item.toLowerCase()),
    ).length;
    const likedMatches = prefs.likes.filter((item) =>
      ingredientText.includes(item.toLowerCase()),
    ).length;
    score += pantryMatches * 18 + likedMatches * 8;
    if (pantryMatches) reasons.push(`uses ${pantryMatches} item${pantryMatches === 1 ? "" : "s"} you already have`);
    if (likedMatches) reasons.push("includes foods you like");
    const protein = metadata.perServing.protein;
    const calories = metadata.perServing.calories;
    if ((prefs.macroApproach === "high-protein" || prefs.macroGoal === "gain") && protein !== null) {
      score += Math.min(45, protein);
      if (protein >= 20) reasons.push(`${protein}g verified protein per serving`);
    }
    if (prefs.macroGoal === "lose" && calories !== null && calories <= 650) {
      score += 18;
      reasons.push(`${calories} verified calories per serving`);
    }
    if (prefs.moneySaver && recipe.ingredientNames.length <= 12) {
      score += 8;
      reasons.push("uses a shorter ingredient list");
    }
    // Popularity breaks otherwise similar matches; it never outranks safety,
    // eating rules, known goal nutrition, or pantry/like relevance.
    score += Math.min(12, Math.log10(Math.max(1, recipe.viewCount || 1)) * 2);
    return { recipe, score, reasons: reasons.slice(0, 3) };
  };
  const personalizedTrendingRecipes = safeTrendingRecipes
    .map(personalizedTrend)
    .sort((a, b) => b.score - a.score);
  const trendLabel = (recipe: LiveVideoRecipe) => {
    const age = recipe.publishedAt
      ? (Date.now() - new Date(recipe.publishedAt).getTime()) / 86400000
      : Infinity;
    if ((recipe.viewCount || 0) >= 250000 && age <= 365) return "Trending now";
    if ((recipe.viewCount || 0) >= 100000) return "Recently popular";
    if ((recipe.viewCount || 0) >= 10000) return "Viral classic";
    return "FlowHF favorite";
  };
  const simpleMealTitles = new Set(
    allSimplePantryOptions.map((meal) => meal.title),
  );
  const scheduledSimpleMeals = selectedVideoMeals
    .filter((meal) => simpleMealTitles.has(meal.title))
    .map((meal) => meal.title);
  const mealSlots = Math.min(5, Math.max(3, prefs.mealsPerDay || 3));
  const seededShuffle = (items: string[], seed: number) => {
    const copy = [...items];
    let state = (seed || 1) >>> 0;
    const random = () => {
      state = (state * 1664525 + 1013904223) >>> 0;
      return state / 4294967296;
    };
    for (let index = copy.length - 1; index > 0; index--) {
      const swap = Math.floor(random() * (index + 1));
      [copy[index], copy[swap]] = [copy[swap], copy[index]];
    }
    return copy;
  };
  const recipeTitles = selectedVideoMeals.map((item) => item.title);
  const mealPeriod = recipeMealPeriod;
  const fitsMealSlot = (title: string, slot: number) => mealFitsSlot(fullRecipeFor(title), slot, prefs.breakfastPreference);
  const sweetTreatTitles = recipeTitles.filter((title) => declaredMealPeriods(fullRecipeFor(title)).includes('snack'));
  const mainRecipeTitles = recipeTitles.filter(
    (title) => !sweetTreatTitles.includes(title),
  );
  const planSeed =
    planVersion +
    1 +
    recipeTitles.reduce(
      (sum, title) =>
        sum + [...title].reduce((value, char) => value + char.charCodeAt(0), 0),
      0,
    );
  const endlessDeck = seededShuffle(
    mainRecipeTitles.length ? mainRecipeTitles : recipeTitles,
    planSeed,
  );
  const generatedCounts = new Map<string, number>(),
    repeatCap =
      prefs.repeatPreference === "Meal prep and repeat"
        ? Infinity
        : Math.max(1, prefs.maxRepeatsPerWeek || 2);
  const generatedDays = Array.from({ length: 7 }, (_, day) => {
    const deck = seededShuffle(endlessDeck, planSeed + (day + 1) * 7919);
    const meals = Array.from({ length: mealSlots }, (_, slot) => {
      const preferred =
        slot === 0 && scheduledSimpleMeals.length
          ? scheduledSimpleMeals[
              (day + planVersion) % scheduledSimpleMeals.length
            ]
          : undefined;
      const candidates = (
        [preferred, ...deck].filter(Boolean) as string[]
      ).filter((title) => fitsMealSlot(title, slot));
      const meal =
        candidates.find(
          (title) => (generatedCounts.get(title) || 0) < repeatCap,
        ) ||
        (prefs.repeatPreference === "Meal prep and repeat" && candidates[0]) ||
        "";
      if (meal) generatedCounts.set(meal, (generatedCounts.get(meal) || 0) + 1);
      return meal;
    });
    if (prefs.sweetTreat && sweetTreatTitles.length) {
      const treat = sweetTreatTitles.find(
        (title) => (generatedCounts.get(title) || 0) < repeatCap,
      );
      if (treat) {
        meals.push(treat);
        generatedCounts.set(treat, (generatedCounts.get(treat) || 0) + 1);
      }
    }
    return meals;
  });
  const { days, quarantinedMeals } = inspectMealSchedule(prefs.mealSchedule || generatedDays,
    (title, recipeId) => {
      const recipe = fullRecipeFor(title, recipeId);
      return { ...recipe,
        identityFound: ["resolved", "catalog"].includes(recipeIdentity(title, recipeId).status),
        compatibleEnvironment: recipeApplianceCompatible({ ...recipe, title }, selectedAppliances) &&
          (!["keto", "Keto"].includes(String(prefs.macroApproach || prefs.dietPattern)) || ketoCompatible({ title, required: recipe.ingredients })),
      };
    }, restrictionProfile, prefs, pantryItems);
  useEffect(() => {
    // Save a newly generated schedule only. Never erase a saved incompatible plan.
    if (requestedPlanGeneration.current && prefs.mealSchedule === undefined && mode === "plan" && generatedDays.flat().some(Boolean)) {
      requestedPlanGeneration.current = false;
      setPrefs((current) => {
        if (current.mealSchedule !== undefined) return current;
        const captured = captureScheduledRecipeSources(generatedDays, [...(data.userRecipes || []), ...availableRemoteRecipes]);
        const remoteSnapshots = availableRemoteRecipes.filter(recipe => captured.snapshots.some(snapshot => snapshot.id === recipe.id));
        return { ...current, mealSchedule: generatedDays, mealRecipeIds: captured.mealRecipeIds,
          addedRecipes: [...(current.addedRecipes || []), ...remoteSnapshots.filter(recipe => !(current.addedRecipes || []).some(saved => saved.id === recipe.id))] };
      });
    }
  }, [prefs.mealSchedule, mode, planVersion, recipeTitles.join("|")]);

  const addSearchedRecipe = (recipe: LiveVideoRecipe) => {
    try {
      const completeness=recipeCompleteness(recipe);
      if(!completeness.complete) throw new Error(completeness.reason);
      const declared = declaredMealPeriods(recipe);
      const chosen = recipePeriodDrafts[recipe.id] || (declared.length === 1 ? declared[0] : '');
      if (!chosen) throw new Error('Choose the meal period for this recipe before adding it. Flow will not guess from its name.');
      const confirmed = confirmRecipePeriod(recipe,chosen);
      const preferredSlot = MEAL_PERIODS.indexOf(chosen);
      if (!recipeApplianceCompatible(recipe, selectedAppliances) ||
          (["keto", "Keto"].includes(String(prefs.macroApproach || prefs.dietPattern)) && !ketoCompatible({ title: recipe.title, required: recipe.ingredientNames })))
        throw new Error("This recipe does not fit your appliance or carbohydrate settings.");
      const next = addRecipeToMealSchedule(prefs, prefs.mealSchedule || generatedDays, selectedMealDay, preferredSlot, confirmed, restrictionProfile);
      setPrefs(next);
      setData((current) => ({ ...current, mealPrefs: next }));
      setRequestedRecipeTitle(recipe.title);
      setRecipeSearchMessage("Added only this recipe to the selected day. The grocery list is scoped to this recipe; your pantry preference is unchanged.");
      setShowGrocery(true);
    } catch (error) {
      setRecipeSearchMessage(error instanceof Error ? error.message : "This recipe could not be added.");
    }
  };
  const recipePeriodControl = (recipe: LiveVideoRecipe) => {
    const declared = declaredMealPeriods(recipe);
    return <label>Meal period
      <select aria-label={`Meal period for ${recipe.title}`} value={recipePeriodDrafts[recipe.id] || (declared.length === 1 ? declared[0] : '')}
        onChange={event=>setRecipePeriodDrafts(current=>({...current,[recipe.id]:event.target.value}))}>
        <option value="">Choose before adding</option>
        {MEAL_PERIODS.map(period=><option key={period} value={period}>{period.charAt(0).toUpperCase()+period.slice(1)}</option>)}
      </select>
    </label>;
  };
  const confirmSavedMealPeriod = (item: {day:number;slot:number;title:string}) => {
    try {
      const identity = recipeIdentity(item.title,prefs.mealRecipeIds?.[`${item.day}:${item.slot}`]);
      if (!identity.source || identity.status !== 'resolved') throw new Error('Reload the exact saved recipe first. Its meal period cannot be confirmed without a matching record.');
      if (!validateRecipe(identity.source,restrictionProfile).allowed) throw new Error('This recipe conflicts with your restrictions. Confirming its meal period cannot override them.');
      const confirmed = confirmRecipePeriod(identity.source,MEAL_PERIODS[Math.min(item.slot,3)]);
      const isPrivateRecipe = (data.userRecipes || []).some(recipe=>recipe.id===confirmed.id);
      const next = isPrivateRecipe ? prefs : {...prefs,addedRecipes:[...(prefs.addedRecipes || []).filter(recipe=>recipe.id!==confirmed.id),confirmed]};
      setPrefs(next);
      setData(current=>({...current,mealPrefs:next,userRecipes:(current.userRecipes || []).map(recipe=>recipe.id===confirmed.id ? {...recipe,mealPeriods:confirmed.mealPeriods,mealPeriodSource:confirmed.mealPeriodSource} : recipe)}));
      setRecipeSearchMessage(`Confirmed ${item.title} for ${MEAL_PERIODS[Math.min(item.slot,3)]}. No meal slots or ingredient restrictions were changed.`);
    } catch(error) {setRecipeSearchMessage(error instanceof Error ? error.message : 'Could not confirm this recipe. Your saved plan is unchanged.');}
  };
  const swapMeal = (day: number, slot: number) => {
    const current = days[day]?.[slot];
    const alternatives = selectedVideoMeals.filter((item) =>
      item.title !== current && fitsMealSlot(item.title, slot) &&
      validateRecipe(fullRecipeFor(item.title), restrictionProfile).allowed);
    if (!alternatives.length) {
      setRecipeSearchMessage("No compatible swap for this meal period, pantry, appliances, and restrictions. Nothing was changed.");
      return;
    }
    try {
      const selected = alternatives[(planVersion + day + slot) % alternatives.length];
      const schedule = swapRecipeInSchedule(prefs.mealSchedule || generatedDays, day, slot,
        { ...fullRecipeFor(selected.title), title: selected.title }, restrictionProfile, prefs, pantryItems);
      const ids = { ...(prefs.mealRecipeIds || {}) };
      delete ids[`${day}:${slot}`];
      const next = { ...prefs, mealSchedule: schedule, mealRecipeIds: ids,
        mealGroceryOverrides: (prefs.mealGroceryOverrides || []).filter((item) => item.day !== day || item.slot !== slot) };
      setPrefs(next);
      setData((current) => ({ ...current, mealPrefs: next }));
    } catch (error) {
      setRecipeSearchMessage(error instanceof Error ? error.message : "The meal could not be swapped.");
    }
  };
  const weeklySlots =
    (mealSlots + (prefs.sweetTreat && sweetTreatTitles.length ? 1 : 0)) * 7;
  const possibilityLabel =
    recipeTitles.length > 1
      ? `${recipeTitles.length.toLocaleString()} compatible recipes available for varied weekly plans`
      : recipeTitles.length === 1
        ? "1 compatible pantry recipe—variation needs groceries"
        : "Waiting for safe matches";
  const scopedRecipe = prefs.groceryScope?.kind === "recipe"
    ? availableRemoteRecipes.find((recipe) => recipe.id === prefs.groceryScope?.recipeId)
    : undefined;
  const scopeMissing = prefs.groceryScope?.kind === "recipe" && !scopedRecipe;
  const scopedRecipeSafety = scopedRecipe ? validateRecipe(scopedRecipe, restrictionProfile) : undefined;
  const groceryRecipes = prefs.groceryScope?.kind === "recipe"
    ? scopedRecipe ? [scopedRecipe] : []
    : days.flatMap((meals, day) => meals.flatMap((title, slot) => title ?
        [fullRecipeFor(title, prefs.mealRecipeIds?.[`${day}:${slot}`])] : []));
  const confirmWrittenSources = () => {
    try {
      const next=confirmWrittenScheduleSources(prefs,prefs.mealSchedule || [],(title:string):LiveVideoRecipe|null=>{
        if(recipeIdentity(title).status!=='catalog' || !recipeCatalog[title.toLowerCase()]) return null;
        const recipe=fullRecipeFor(title),meta=recipe.metadata;
        return {id:`catalog-v1:${encodeURIComponent(title.toLowerCase())}`,title,category:'Written recipe',cuisine:'Source recipe',image:recipe.imageUrl || '',
          videoId:'',videoUrl:'',sourceUrl:recipe.sourceUrl || '',ingredients:recipe.ingredients,ingredientNames:recipe.ingredients.map(ingredientKey),instructions:recipe.instructions,tags:[],
          servings:meta.servings ?? undefined,prepMinutes:meta.prepMinutes ?? undefined,cookMinutes:meta.cookMinutes ?? undefined,
          mealPeriods:declaredMealPeriods(recipe),mealPeriodSource:'reviewed-catalog',
          nutritionBasis:meta.nutritionBasis,nutritionDataSource:meta.nutritionDataSource,
          ...Object.fromEntries(['calories','protein','carbs','fat','fiber','sodium','potassium'].filter(key=>meta.perServing[key]!==null).map(key=>[key,meta.perServing[key]]))};
      },restrictionProfile);
      setPrefs(next);setData(current=>({...current,mealPrefs:next}));
      setRecipeSearchMessage('Confirmed exact existing written sources without changing the calendar. Unknown quantities, nutrition and pricing remain unknown. Wait for account saving before optimization.');
    } catch {setRecipeSearchMessage('Written sources could not be confirmed. Your saved plan is unchanged; review the exact recipe records.');}
  };
  // Full recipe validation precedes grocery extraction; discretionary cuisine
  // staples and unrelated search-result collections never enter this basket.
  const groceryBasket = buildGroceryBasket(groceryRecipes.map((recipe) => ({
    recipe, selectedServings: householdSize,
  })), pantryItems, restrictionProfile);
  const groceryItems = groceryBasket.items.filter((item) => item.state !== "owned").map((item) => item.label);
  const groceryRow = (label: string) => groceryBasket.items.find((item) => item.label === label) || { id: ingredientKey(label), key: ingredientKey(label) };
  const normalizeIngredientName = (label: string) => groceryRow(label).id;
  const groceryFoods = groceryItems.filter((item) => !isSeasoningIngredient(item));
  const grocerySeasonings = groceryItems.filter(isSeasoningIngredient);
  const basketPrice = priceGroceryBasket(groceryBasket.items);
  const planningBill=estimateGroceryBasket(groceryBasket.items);
  const planningBillLabel=planningBill.low===null||planningBill.high===null?"Needs quantities":planningBill.low===planningBill.high?`$${planningBill.low.toFixed(2)}`:`$${planningBill.low.toFixed(2)}–$${planningBill.high.toFixed(2)}`;
  const planningLine=(label:string)=>planningBill.lines.find(line=>line.id===groceryRow(label).id);
  const priceLabel = (value: number | null) => value === null ? "Not available" : `$${value.toFixed(2)}`;
  const storeCatalog: StoreModel[] = [
    {
      name: "Aldi",
      note: "Open this retailer to confirm local package prices and availability",
      url: "https://www.aldi.us/",
      shop: "https://new.aldi.us/",
    },
    {
      name: "Walmart",
      note: "Open this retailer to confirm local pickup or delivery prices",
      url: "https://www.walmart.com/store/finder",
      shop: "https://www.walmart.com/cp/food/976759",
    },
    {
      name: "Kroger",
      note: "Open this retailer to confirm local prices and digital coupons",
      url: "https://www.kroger.com/stores/grocery",
      shop: "https://www.kroger.com/",
    },
    {
      name: "Target",
      note: "Open this retailer to confirm local pickup prices and offers",
      url: "https://www.target.com/store-locator/find-stores",
      shop: "https://www.target.com/c/grocery/-/N-5xt1a",
    },
    {
      name: "Instacart",
      note: "Open this service to confirm retailer prices, fees, and markups",
      url: "https://www.instacart.com/store",
      shop: "https://www.instacart.com/",
    },
  ];
  const chainDetails = (name: string) =>
    storeCatalog.find((store) =>
      name.toLowerCase().includes(store.name.toLowerCase()),
    ) || {
      name,
      note: "Open this store to confirm current shelf or online prices",
      url: `https://www.google.com/maps/search/${encodeURIComponent(name)}`,
      shop: `https://www.google.com/search?q=${encodeURIComponent(`${name} online grocery shopping`)}`,
    };
  const favoriteStoreModels = (prefs.favoriteStores || []).map((name) =>
    chainDetails(name),
  );
  const storesForComparison = localStores.length
    ? localStores.map((local) => ({
        ...chainDetails(local.name),
        name: local.name,
        address: local.address,
        distance: local.distance,
        url: `https://www.google.com/maps/search/?api=1&query=${local.latitude},${local.longitude}`,
        mapUrl: local.mapUrl,
        osmId: local.osmId,
      }))
    : prefs.locationChoice === "store"
      ? favoriteStoreModels.filter(
          (store, index, list) =>
            list.findIndex(
              (item) => item.name.toLowerCase() === store.name.toLowerCase(),
            ) === index,
        )
      : [];
  // Current location provider supplies no verified local package quotes.
  const storeEstimates = storesForComparison.map((store) => ({ ...store, total: basketPrice.subtotal }));
  const estimatedTotal = basketPrice.subtotal;
  const mapSearchUrl = prefs.coordinates
    ? `https://www.google.com/maps/search/grocery+stores/@${prefs.coordinates.latitude},${prefs.coordinates.longitude},13z`
    : prefs.manualLocation
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`grocery stores near ${prefs.manualLocation}`)}`
      : "https://www.google.com/maps/search/grocery+stores/";
  const activeRecipeIdentity = !activeRecipe || ["resolved", "catalog"].includes(recipeIdentity(activeRecipe.meal, activeRecipe.recipeId).status);
  const activeRecipeSafety = activeRecipe ? validateRecipe(fullRecipeFor(activeRecipe.meal, activeRecipe.recipeId), restrictionProfile) : null;
  const activeRecipeDetails = activeRecipe && activeRecipeIdentity && activeRecipeSafety?.allowed
    ? recipeFor(activeRecipe.meal, activeRecipe.recipeId)
    : null;
  const activeRecipeRecord = activeRecipe
    ? availableRemoteRecipes.find((recipe) =>
        activeRecipe.recipeId
          ? recipe.id === activeRecipe.recipeId
          : recipe.title.toLowerCase() === activeRecipe.meal.toLowerCase(),
      )
    : undefined;
  const mealSlotName = (slot: number) =>
    prefs.sweetTreat && slot === mealSlots
      ? "SWEET TREAT"
      : ["BREAKFAST", "LUNCH", "DINNER", "SNACK", "SNACK"][slot] || "MEAL";
  useEffect(() => {
    const guideLength = activeRecipeDetails?.instructions.length || 0;
    if (!recipeGuidePlaying || !guideLength) return;
    const timer = setInterval(
      () =>
        setRecipeGuideStep((current) => {
          if (current >= guideLength - 1) {
            setRecipeGuidePlaying(false);
            return current;
          }
          return current + 1;
        }),
      5000,
    );
    return () => clearInterval(timer);
  }, [recipeGuidePlaying, activeRecipeDetails?.instructions.length]);
  const useLocation = () => {
    setPrefs(current=>({ ...current, locationChoice: "location",manualLocation:undefined }));
    setManualLocationDraft("");
    if (!navigator.geolocation)
      return setLocationMessage(
        "Location is not supported in this browser. Choose a favorite store instead.",
      );
    setLocationMessage("Checking your location…");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setPrefs((current) => ({
          ...current,
          locationChoice: "location",
          manualLocation:undefined,
          coordinates: {
            latitude: p.coords.latitude,
            longitude: p.coords.longitude,
            accuracy: p.coords.accuracy,
          },
        }));
        setLocationMessage(
          `Location received with approximately ${Math.round(p.coords.accuracy)}-meter device accuracy. Confirming nearby stores…`,
        );
      },
      (error) =>
        setLocationMessage(
          error.code === 1
            ? "Location permission was declined. Share it in your browser settings or choose a store manually."
            : error.code === 2
              ? "Your device could not determine an accurate location. Try near a window or choose a store manually."
              : "Location timed out. Try again or choose a store manually.",
        ),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    );
  };
  if (activeRecipe && !activeRecipeDetails) {
    return <section className="recipe-detail-page">
      <h1>Recipe needs review</h1>
      <p role="alert">{!activeRecipeIdentity ? "The exact saved recipe could not be restored. Try loading it again; Flow will not substitute a same-named recipe." : activeRecipeSafety?.notices.join(" ") || "This saved recipe conflicts with your current restrictions. Its saved record has not been deleted."}</p>
      <button onClick={() => setActiveRecipe(null)}>Back to meal plan</button>
    </section>;
  }
  if (activeRecipe && activeRecipeDetails) {
    const allGuideSteps = activeRecipeDetails.instructions;
    const originalYield = activeRecipeDetails.servings > 0 ? activeRecipeDetails.servings : null,
      selectedServings = Math.max(1, householdSize),
      servingMultiplier = originalYield ? selectedServings / originalYield : null,
      scaledIngredients = activeRecipeDetails.ingredients.map((item) =>
        servingMultiplier ? scaleIngredientLine(item, servingMultiplier) : item,
      );
    const visibleGuideStep = Math.min(
      recipeGuideStep,
      Math.max(0, allGuideSteps.length - 1),
    );
    const recipeVisualKind = /smoothie/i.test(activeRecipe.meal)
      ? "blender"
      : /sandwich|toast|muffin|bagel|burger/i.test(activeRecipe.meal)
        ? "sandwich"
        : /quesadilla|taco|wrap|pita/i.test(activeRecipe.meal)
          ? "wrap"
          : /pasta|spaghetti|macaroni|noodle/i.test(activeRecipe.meal)
            ? "pasta"
            : /omelet|scramble|egg/i.test(activeRecipe.meal)
              ? "griddle"
              : /bowl|oatmeal|yogurt|rice|quinoa/i.test(activeRecipe.meal)
                ? "bowl"
                : /plate|vegetable/i.test(activeRecipe.meal)
                  ? "plate"
                  : activeRecipeDetails.metadata.cookMinutes === 0
                    ? "chilled"
                    : "pot";
    const visualIngredients = activeRecipeDetails.ingredients
      .slice(0, 4)
      .map((item) =>
        item
          .replace(
            /^\s*[\d¼½¾⅓⅔⅛⅜⅝⅞.,/ -]+\s*(ounces?|oz|cups?|tablespoons?|tbsp|teaspoons?|tsp|slices?|large|small|medium)?\s*/i,
            "",
          )
          .replace(/,.*$/, "")
          .trim(),
      );
    const dishVisual = (
      <div
        className={`cooking-visual ${recipeVisualKind}`}
        role="img"
        aria-label={`Illustrated serving guide for ${activeRecipe.meal}`}
      >
        <strong>{activeRecipe.meal}</strong>
        <div className="visual-steam">
          <i />
          <i />
          <i />
        </div>
        <div className="visual-vessel">
          <b />
          <div className="visual-food">
            {visualIngredients.map((item) => (
              <span key={item}>{item}</span>
            ))}
          </div>
        </div>
        <small>Dish preview · use the measured recipe below</small>
      </div>
    );
    return (
      <div className="page recipe-detail-page">
        <button
          className="recipe-back"
          onClick={() => {
            setActiveRecipe(null);
            setRecipeGuidePlaying(false);
            setRecipeGuideStep(0);
          }}
        >
          ← Back to meal plan
        </button>
        <header className="recipe-detail-hero">
          <div>
            <span>
              {activeRecipe.dateLabel.toUpperCase()} ·{" "}
              {mealSlotName(activeRecipe.slot)}
            </span>
            <h1>{activeRecipe.meal}</h1>
            <p>
              Ingredients and method stay tied to this recipe. Missing yield,
              timing or nutrition is shown explicitly for your review.
            </p>
            <small>
              Original yield: {originalYield || "Not available"} · Selected servings:{" "}
              {selectedServings} · Scaling multiplier:{" "}
              {servingMultiplier ? `${servingMultiplier.toFixed(2)}×` : "Not available — confirm source yield before scaling"}
            </small>
            <div className="recipe-detail-context" aria-label="Recipe compatibility">
              <span>{prefs.dietPattern || "Your eating style"}</span>
              <span>{activeRecipeRecord?.allergens?.length ? `Allergens: ${activeRecipeRecord.allergens.join(", ")}` : "No declared allergens in source"}</span>
              <span>{activeRecipeRecord ? `${recipePantryCoverage(activeRecipeRecord).owned} pantry matches` : "Pantry match unavailable"}</span>
            </div>
            {activeRecipeRecord && (
              <div className="recipe-detail-actions">
                <button
                  type="button"
                  aria-pressed={favoriteRecipeIds.has(activeRecipeRecord.id)}
                  onClick={() => toggleFavoriteRecipe(activeRecipeRecord)}
                >
                  {favoriteRecipeIds.has(activeRecipeRecord.id) ? "♥ Saved recipe" : "♡ Save recipe"}
                </button>
                <button type="button" onClick={() => showRecipeGroceries(activeRecipeRecord)}>
                  View missing groceries
                </button>
              </div>
            )}
          </div>
          <div className="recipe-hero-stats">
            <span>
              <b>
                {activeRecipeDetails.metadata.prepMinutes !== null
                  ? activeRecipeDetails.prepMinutes
                  : "—"}
              </b>{" "}
              {activeRecipeDetails.metadata.prepMinutes !== null
                ? "min prep"
                : "prep unavailable"}
            </span>
            <span>
              <b>
                {activeRecipeDetails.metadata.cookMinutes !== null
                  ? activeRecipeDetails.cookMinutes
                  : "—"}
              </b>{" "}
              {activeRecipeDetails.metadata.cookMinutes !== null
                ? "min cook"
                : "cook time unavailable"}
            </span>
            <span>
              <b>
                {activeRecipeDetails.metadata.perServing.protein !== null
                  ? `${activeRecipeDetails.proteinEstimate}g`
                  : "—"}
              </b>{" "}
              {activeRecipeDetails.proteinEstimate > 0
                ? "protein"
                : "nutrition unavailable"}
            </span>
          </div>
        </header>
        <section
          className="guided-recipe-video"
          aria-label={`Cooking video and guide for ${activeRecipe.meal}`}
        >
          {activeRecipeDetails.verifiedVideo ? (
            <>
              <div className="verified-video-heading">
                <div>
                  <span className="video-kicker">EXACT RECIPE VIDEO</span>
                  <h2>Cook along with the matching dish</h2>
                </div>
                <span className="verified-recipe-badge">✓ Verified source</span>
              </div>
              <div className="recipe-iframe-wrap">
                <iframe
                  src={activeRecipeDetails.videoUrl}
                  title={`${activeRecipe.meal} official cooking demonstration`}
                  loading="lazy"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  referrerPolicy="strict-origin-when-cross-origin"
                  allowFullScreen
                />
              </div>
              <p className="video-attribution">
                {activeRecipeDetails.sourceLabel}. The video remains hosted by
                its publisher.{" "}
                <a
                  href={activeRecipeDetails.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  View the official source ↗
                </a>
              </p>
            </>
          ) : activeRecipeDetails.imageUrl ? (
            <div className="exact-recipe-photo">
              <span className="video-kicker">EXACT RECIPE PHOTO</span>
              <h2>See what you’re making</h2>
              <img
                src={activeRecipeDetails.imageUrl}
                alt={`Flavorful finished ${activeRecipe.meal}, matching the listed ingredients`}
              />
              <p>
                Created specifically for this recipe’s listed ingredients—no
                unrelated garnish or extra food added.
              </p>
            </div>
          ) : activeRecipeDetails.sourceUrl ? (
            <div className="no-exact-video visual-recipe-card">
              <span className="video-kicker">VERIFIED RECIPE GUIDE</span>
              <h2>Follow the measured method</h2>
              {dishVisual}
              <p>
                This recipe preserves its published ingredients and method, but no
                matching embeddable video was found. It will not substitute an
                unrelated clip.{" "}
                <a
                  href={activeRecipeDetails.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  View {activeRecipeDetails.sourceLabel} ↗
                </a>
              </p>
            </div>
          ) : (
            <div className="no-exact-video visual-recipe-card">
              <span className="video-kicker">STEP-BY-STEP RECIPE</span>
              <h2>Make this simple dish confidently</h2>
              {dishVisual}
              <p>
                An exact photo is not shown unless it matches this recipe’s
                actual ingredients. Follow the quantities and step-by-step guide
                below.
              </p>
            </div>
          )}
          <div className="recipe-video-screen step-walkthrough">
            <span className="video-kicker">STEP-BY-STEP GUIDE</span>
            <b>
              Step {visibleGuideStep + 1} of {allGuideSteps.length}
            </b>
            <p>{allGuideSteps[visibleGuideStep]}</p>
            <div className="video-progress">
              <i
                style={{
                  width: `${((visibleGuideStep + 1) / Math.max(1, allGuideSteps.length)) * 100}%`,
                }}
              />
            </div>
          </div>
          <div className="video-controls">
            <button
              onClick={() =>
                setRecipeGuideStep(Math.max(0, visibleGuideStep - 1))
              }
            >
              Previous
            </button>
            <button
              className="primary"
              onClick={() => setRecipeGuidePlaying((value) => !value)}
            >
              {recipeGuidePlaying ? "Pause" : "Play walkthrough"}
            </button>
            <button
              onClick={() =>
                setRecipeGuideStep(
                  Math.min(allGuideSteps.length - 1, visibleGuideStep + 1),
                )
              }
            >
              Next
            </button>
          </div>
        </section>
        <div className="recipe-detail-grid">
          <section>
            <span>
              INGREDIENTS · {selectedServings}{" "}
              {selectedServings === 1 ? "SERVING" : "SERVINGS"}
            </span>
            <h2>What you’ll need</h2>
            <ul>
              {scaledIngredients.map((item, index) => (
                <li className="recipe-ingredient-row" key={`${item}-${index}`}>
                  <span>{item}</span>
                  <small>
                    {pantryIngredientKeys.has(ingredientKey(activeRecipeDetails.ingredients[index]))
                      ? "In your pantry"
                      : "Needed"}
                  </small>
                </li>
              ))}
            </ul>
          </section>
          <section>
            <span>COOKING FIRST</span>
            <h2>Times &amp; doneness</h2>
            {activeRecipeDetails.cookingGuides.length ? (
              <ol>
                {activeRecipeDetails.cookingGuides.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ol>
            ) : (
              <p>
                Separate cooking guidance is not available. Follow the complete
                method and verified source.
              </p>
            )}
          </section>
          <section className="recipe-method">
            <span>METHOD</span>
            <h2>Make the complete dish</h2>
            <ol>
              {activeRecipeDetails.instructions.map((step, index) => (
                <li key={step}>
                  <b>{index + 1}</b>
                  <p>{step}</p>
                </li>
              ))}
            </ol>
          </section>
          <section>
            <span>FLAVOR</span>
            <h2>Season it accurately</h2>
            <p>{activeRecipeDetails.flavor}</p>
            <div className="recipe-nutrition">
              <b>Nutrition per serving</b>
              {Object.entries(activeRecipeDetails.metadata.perServing).map(([name, value]) => (
                <span key={name}>{name}: {value === null ? "Not available" : `${Math.round(value * 10) / 10}${name === "calories" ? " kcal" : ["sodium","potassium"].includes(name) ? " mg" : " g"}`}</span>
              ))}
              <small>{activeRecipeDetails.metadata.nutritionDataSource}. Missing nutrient coverage is not presented as zero or a complete total. Changing servings changes ingredient quantities, not the nutrition of one serving.</small>
            </div>
          </section>
        </div>
      </div>
    );
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const weekStart = new Date(today);
  weekStart.setDate(today.getDate() - ((today.getDay() + 6) % 7));
  const dateForWeekday = (day: number) => {
    const date = new Date(weekStart);
    date.setDate(weekStart.getDate() + day);
    return date;
  };
  const dateLabel = (date: Date, includeYear = false) =>
    date.toLocaleDateString(undefined, {
      weekday: "long",
      month: "short",
      day: "numeric",
      ...(includeYear ? { year: "numeric" as const } : {}),
    });
  const monthName = today.toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
  });
  const monthLength = new Date(
    today.getFullYear(),
    today.getMonth() + 1,
    0,
  ).getDate();
  const calendarEntries =
    calendarView === "day"
      ? [
          {
            meals: days[selectedMealDay],
            day: selectedMealDay,
            monthDay: dateForWeekday(selectedMealDay).getDate(),
            date: dateForWeekday(selectedMealDay),
          },
        ]
      : calendarView === "week"
        ? days.map((meals, day) => ({
            meals,
            day,
            monthDay: dateForWeekday(day).getDate(),
            date: dateForWeekday(day),
          }))
        : Array.from({ length: monthLength }, (_, index) => {
            const date = new Date(
              today.getFullYear(),
              today.getMonth(),
              index + 1,
            );
            const day = (date.getDay() + 6) % 7;
            return { meals: days[day], day, monthDay: index + 1, date };
          });
  return (
    <div className="page meals-page">
      <Header
        eyebrow={
          mode === "setup"
            ? `MEAL SETUP · ${setupStep + 1} OF 9`
            : "NOURISH YOUR FLOW"
        }
        title={
          mode === "setup"
            ? [
                "Foods you enjoy",
                "Your extra likes & dislikes",
                "What’s in your kitchen?",
                "Allergies to avoid",
                "Health needs to consider",
                "Who are we feeding?",
                "Your eating routine",
                "Macro guidance",
                "Appliances & sweet treats",
              ][setupStep]
            : "Your week, made to fit"
        }
        sub={
          mode === "setup"
            ? "Tell us what you actually enjoy. Picky eaters are welcome here."
            : "Recipes, a clear week at a glance, and one practical shopping list—shaped by the way you eat and live."
        }
      />
      {mode === "setup" ? (
        <>
          <section className="mise-meal-intro">
            <div><span>YOUR FOOD, YOUR WEEK</span><h2>Tell Flow how you eat. We’ll plan the rest.</h2><p>Start with your eating style, then shape the week around your food, kitchen, household, schedule, and budget.</p></div>
            <div className="mise-meal-promises"><span>✦ Safe for your rules</span><span>◷ Built around your day</span><span>▤ One clear grocery list</span></div>
          </section>
          <div className="stepper meal-question-progress">
            {Array.from({ length: 9 }, (_, i) => (
              <i key={i} className={i <= setupStep ? "done" : ""} />
            ))}
          </div>
          <section className="food-picker">
            {setupStep === 0 && (
              <>
                <EatingPatternPicker
                  value={prefs.dietPattern}
                  set={setMealDietPattern}
                />
                {prefs.dietPattern && (
                  <>
                    <div className="meal-plan-mode" role="group" aria-label="Meal plan ingredient strategy">
                      <button type="button" aria-pressed={prefs.pantryOnly === true} className={prefs.pantryOnly === true ? "selected" : ""} onClick={() => updatePrefs({ pantryOnly: true })}>Use what I have</button>
                      <button type="button" aria-pressed={prefs.pantryOnly !== true} className={prefs.pantryOnly !== true ? "selected" : ""} onClick={() => updatePrefs({ pantryOnly: false })}>Plan my week + grocery list</button>
                    </div>
                    <p className="meal-plan-mode-note">{prefs.pantryOnly === true ? "We’ll use only confirmed kitchen ingredients. If the list cannot make a complete meal, Flow will tell you what is missing." : "Flow will prioritize your kitchen first, then choose compatible recipes and collect only the missing ingredients."}</p>
                    <div className="food-tabs">
                      {foodGroups.map((g, i) => (
                        <button
                          key={g.name}
                          className={category === i ? "active" : ""}
                          onClick={() => {
                            setCategory(i);
                            setFoodSearch("");
                            setVisibleFoodCount(18);
                          }}
                        >
                          <span>{g.icon}</span>
                          {g.name}
                        </button>
                      ))}
                    </div>
                    <div className="food-content">
                      <div className="food-heading">
                        <div>
                          <span>CHOOSE WHAT WORKS</span>
                          <h2>{foodGroups[category].name}</h2>
                          <p>
                            Tap once to like, twice to dislike. Leave it blank
                            if you’re neutral.
                          </p>
                          <p className="preference-inventory-note">
                            <b>Likes are preferences—not pantry items.</b> Flow
                            only treats food entered under “What’s in your
                            kitchen?” as something you already have.
                          </p>
                        </div>
                        <div className="preference-key">
                          <i className="like-dot" />
                          Like <i className="dislike-dot" />
                          Dislike
                        </div>
                      </div>
                      <div className="endless-food-tools">
                        <label>
                          <span>Search this category</span>
                          <input
                            value={foodSearch}
                            onChange={(e) => {
                              setFoodSearch(e.target.value);
                              setVisibleFoodCount(18);
                            }}
                            placeholder={`Search ${foodGroups[category].name.toLowerCase()}…`}
                          />
                        </label>
                        <div>
                          <label>
                            <span>Add anything we missed</span>
                            <input
                              value={customFood}
                              onChange={(e) => setCustomFood(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  addCustomFood("likes");
                                }
                              }}
                              placeholder="Brand, ingredient, dish, texture…"
                            />
                          </label>
                          <button onClick={() => addCustomFood("likes")}>
                            ♡ I like it
                          </button>
                          <button onClick={() => addCustomFood("dislikes")}>
                            × Never
                          </button>
                        </div>
                        <p>
                          <b>Your options never end here.</b> Type any food,
                          brand, cultural dish, preparation, or texture—even if
                          it is not one of Flow’s suggestions.
                        </p>
                      </div>
                      <div className="food-grid">
                        {foodGroups[category].foods
                          .filter((food) =>
                            foodAllowed(
                              prefs.dietPattern,
                              foodGroups[category].name,
                              food,
                            ),
                          )
                          .filter((food) =>
                            food
                              .toLowerCase()
                              .includes(foodSearch.trim().toLowerCase()),
                          )
                          .slice(0, visibleFoodCount)
                          .map((food) => (
                            <button
                              key={food}
                              className={
                                prefs.likes.includes(food)
                                  ? "liked"
                                  : prefs.dislikes.includes(food)
                                    ? "disliked"
                                    : ""
                              }
                              onClick={() =>
                                toggle(
                                  food,
                                  prefs.likes.includes(food)
                                    ? "dislikes"
                                    : "likes",
                                )
                              }
                            >
                              <span>
                                {prefs.likes.includes(food)
                                  ? "♡"
                                  : prefs.dislikes.includes(food)
                                    ? "×"
                                    : "+"}
                              </span>
                              {food}
                              <small>
                                {prefs.likes.includes(food)
                                  ? "Like"
                                  : prefs.dislikes.includes(food)
                                    ? "No thanks"
                                    : "Neutral"}
                              </small>
                            </button>
                          ))}
                      </div>
                      {foodGroups[category].foods
                        .filter((food) =>
                          foodAllowed(
                            prefs.dietPattern,
                            foodGroups[category].name,
                            food,
                          ),
                        )
                        .filter((food) =>
                          food
                            .toLowerCase()
                            .includes(foodSearch.trim().toLowerCase()),
                        ).length > visibleFoodCount && (
                        <button
                          className="load-more-foods"
                          onClick={() =>
                            setVisibleFoodCount((count) => count + 18)
                          }
                        >
                          Show more options ↓
                        </button>
                      )}
                      {foodSearch &&
                        foodGroups[category].foods
                          .filter((food) =>
                            foodAllowed(
                              prefs.dietPattern,
                              foodGroups[category].name,
                              food,
                            ),
                          )
                          .filter((food) =>
                            food
                              .toLowerCase()
                              .includes(foodSearch.trim().toLowerCase()),
                          ).length === 0 && (
                          <div className="no-food-search">
                            <b>No preset match—and that’s okay.</b>
                            <span>
                              Type it above and mark it as a like or a never.
                              Flow will remember your exact wording.
                            </span>
                          </div>
                        )}
                    </div>
                  </>
                )}
              </>
            )}
            <div className="food-content meal-question-page">
              {setupStep === 1 && (
                <>
                  <div className="extras-grid">
                    <label>
                      <b>Anything else you love?</b>
                      <small>
                        Add brands, exact dishes, textures—anything helpful.
                      </small>
                      <textarea
                        rows={3}
                        placeholder="Example: plain bagels, crispy chicken, smooth yogurt…"
                        value={prefs.extrasLiked}
                        onChange={(e) =>
                          setPrefs({ ...prefs, extrasLiked: e.target.value })
                        }
                      />
                    </label>
                    <label>
                      <b>Anything else you won’t eat?</b>
                      <small>
                        No explanation needed. Flow will work around it.
                      </small>
                      <textarea
                        rows={3}
                        placeholder="Example: mixed textures, onions, spicy foods…"
                        value={prefs.extrasDisliked}
                        onChange={(e) =>
                          setPrefs({ ...prefs, extrasDisliked: e.target.value })
                        }
                      />
                    </label>
                  </div>
                </>
              )}
              {setupStep === 2 && (
                <section className="pantry-coach">
                  <div className="coach-title">
                    <span>♨</span>
                    <div>
                      <b>What’s in your kitchen?</b>
                      <small>
                        List anything you have—even random odds and ends. Flow
                        will build meals around it and suggest healthier,
                        flavorful swaps.
                      </small>
                    </div>
                  </div>
                  <section className="kitchen-photo-review">
                    <div>
                      <b>Show Flow your fridge, freezer, or pantry</b>
                      <small>
                        When you choose Analyze, compressed copies are sent
                        securely for one-time inventory detection and are not
                        saved to another user’s profile. You confirm every item
                        before Flow uses it. A full view plus overlapping
                        close-ups works best for half-hidden labels and deep
                        shelves.
                      </small>
                    </div>
                    <label className="kitchen-photo-upload">
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        capture="environment"
                        onChange={(e) => {
                          const files = Array.from(e.target.files || []);
                          setKitchenPhotos((old) => [
                            ...old,
                            ...files.map((file) => ({
                              url: createMediaUrl(file),
                              name: file.name,
                              file,
                            })),
                          ]);
                          setKitchenAnalysis(null);
                        }}
                      />
                      <span>＋ Take or upload kitchen photos</span>
                      <small>Analysis sends photos to OpenRouter and its model provider. Their retention policies apply; avoid sensitive information. Inventory is saved only after your confirmation.</small>
                    </label>
                    {kitchenPhotos.length > 0 && (
                      <>
                        <div className="kitchen-photo-grid">
                          {kitchenPhotos.map((photo, index) => (
                            <figure key={photo.url}>
                              <img
                                src={photo.url}
                                alt={`Kitchen inventory ${index + 1}`}
                              />
                              <button
                                aria-label={`Remove ${photo.name}`}
                                onClick={() => {
                                  setKitchenPhotos((items) =>
                                    items.filter((_, i) => i !== index),
                                  );
                                  setKitchenAnalysis(null);
                                }}
                              >
                                ×
                              </button>
                            </figure>
                          ))}
                        </div>
                        <button
                          className="analyze-kitchen-button"
                          disabled={kitchenAnalyzing}
                          onClick={async () => {
                            const isCurrent=captureMediaRequest();
                            setKitchenAnalyzing(true);
                            setKitchenAnalysisMessage("");
                            try {
                              const result=await analyzeKitchenFiles(
                                  kitchenPhotos.map((photo) => photo.file),
                                  data.profileId || '',
                                );
                              if(isCurrent())setKitchenAnalysis(result);
                            } catch (error) {
                              if(!isCurrent())return;
                              setKitchenAnalysisMessage(
                                error instanceof Error
                                  ? error.message
                                  : "Analysis failed.",
                              );
                            } finally {
                              if(isCurrent())setKitchenAnalyzing(false);
                            }
                          }}
                        >
                          {kitchenAnalyzing
                            ? "Inspecting every shelf, edge, and partial item…"
                            : "✦ Thoroughly analyze every photo"}
                        </button>
                        {kitchenAnalysisMessage && (
                          <p className="photo-analysis-message">
                            {kitchenAnalysisMessage}
                          </p>
                        )}
                        {kitchenAnalysis && (
                          <div className="kitchen-detection-review">
                            <div>
                              <b>Confirm each detected item</b>
                              <small>
                                Flow labels seasonings separately. Nothing
                                enters either inventory until you tap it.
                              </small>
                            </div>
                            <div>
                              {kitchenAnalysis.items.map((item, index) => {
                                const label = [item.brand, item.name]
                                    .filter(Boolean)
                                    .join(" "),
                                  field = isSeasoningIngredient(label)
                                    ? "seasonings"
                                    : "pantry",
                                  currentValue = prefs[field] || "",
                                  selected = currentValue
                                    .toLowerCase()
                                    .includes(label.toLowerCase());
                                return (
                                  <button
                                    type="button"
                                    key={`${label}-${index}`}
                                    className={selected ? "selected" : ""}
                                    onClick={() => {
                                      const current = currentValue
                                        .split(/,|\n/)
                                        .map((value) => value.trim())
                                        .filter(Boolean);
                                      setPrefs({
                                        ...prefs,
                                        [field]: (selected
                                          ? current.filter(
                                              (value) =>
                                                value.toLowerCase() !==
                                                label.toLowerCase(),
                                            )
                                          : [...current, label]
                                        ).join(", "),
                                      });
                                    }}
                                  >
                                    <span>{selected ? "✓" : "+"}</span>
                                    <b>{label}</b>
                                    <small>
                                      {isSeasoningIngredient(label)
                                        ? "Seasoning · "
                                        : "Food · "}
                                      {item.confidence} confidence
                                      {item.partial
                                        ? " · partially visible"
                                        : ""}
                                      {item.quantity
                                        ? ` · ${item.quantity}`
                                        : ""}
                                      {item.visibleText
                                        ? ` · visible label: “${item.visibleText}”`
                                        : ""}
                                      {item.evidence
                                        ? ` · ${item.evidence}`
                                        : ""}
                                    </small>
                                  </button>
                                );
                              })}
                            </div>
                            {kitchenAnalysis.notes.map((note) => (
                              <p key={note}>Photo tip: {note}</p>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </section>
                  <div className="extras-grid pantry-category-inputs">
                    <label>
                      <b>Foods and main ingredients I have</b>
                      <small>
                        Proteins, produce, grains, dairy, frozen foods, canned
                        foods and other meal components.
                      </small>
                      <textarea
                        rows={4}
                        placeholder="Chicken thighs, canned beans, tortillas, frozen broccoli, rice…"
                        value={prefs.pantry || ""}
                        onChange={(e) =>
                          setPrefs({ ...prefs, pantry: e.target.value })
                        }
                      />
                    </label>
                    <label>
                      <b>Seasonings, herbs and sauces I have</b>
                      <small>
                        Spices and flavor builders are tracked separately and
                        will not be treated as meals.
                      </small>
                      <textarea
                        rows={4}
                        placeholder="Salt, black pepper, garlic powder, paprika, Cajun seasoning, hot sauce…"
                        value={prefs.seasonings || ""}
                        onChange={(e) =>
                          setPrefs({ ...prefs, seasonings: e.target.value })
                        }
                      />
                    </label>
                    <label>
                      <b>Meals or ideas I want to try</b>
                      <textarea
                        rows={4}
                        placeholder="A lighter creamy pasta, crispy tacos, grandma-style chicken…"
                        value={prefs.mealIdeas || ""}
                        onChange={(e) =>
                          setPrefs({ ...prefs, mealIdeas: e.target.value })
                        }
                      />
                    </label>
                  </div>
                  <div className="seasoning-choice">
                    <b>Do you normally season your food?</b>
                    <div>
                      <button
                        className={prefs.seasons === true ? "selected" : ""}
                        onClick={() => setPrefs({ ...prefs, seasons: true })}
                      >
                        Yes, bring the flavor
                      </button>
                      <button
                        className={prefs.seasons === false ? "selected" : ""}
                        onClick={() => setPrefs({ ...prefs, seasons: false })}
                      >
                        Not really
                      </button>
                    </div>
                  </div>
                  {prefs.seasons === false && (
                    <div className="spice-invite">
                      <p>
                        <b>Want Grandma Flow to teach you?</b>
                        <small>
                          Recipes will include friendly, exact spice
                          measurements and explain when to add them—bold flavor,
                          sensible sodium.
                        </small>
                      </p>
                      <button
                        className={prefs.learnSpices ? "selected" : ""}
                        onClick={() =>
                          setPrefs({
                            ...prefs,
                            learnSpices: !prefs.learnSpices,
                          })
                        }
                      >
                        {prefs.learnSpices ? "✓ Teach me" : "Yes, teach me"}
                      </button>
                    </div>
                  )}
                  {(prefs.seasons === true || prefs.learnSpices) && (
                    <div className="flavor-style-picker">
                      <div>
                        <b>Which food traditions and flavors do you enjoy?</b>
                        <small>
                          Choose as many as you like. Flow uses cuisine-inspired
                          seasoning profiles while keeping every recipe
                          approachable.
                        </small>
                      </div>
                      <div>
                        {["Southern & soul-food inspired", "Mexican inspired", "Caribbean inspired", "Mediterranean inspired", "Cajun & Creole inspired", "East Asian inspired"].map((style) => (
                          <button
                            key={style}
                            className={
                              (prefs.flavorStyles || []).includes(style)
                                ? "selected"
                                : ""
                            }
                            onClick={() =>
                              setPrefs({
                                ...prefs,
                                flavorStyles: (
                                  prefs.flavorStyles || []
                                ).includes(style)
                                  ? (prefs.flavorStyles || []).filter(
                                      (item) => item !== style,
                                    )
                                  : [...(prefs.flavorStyles || []), style],
                              })
                            }
                          >
                            {(prefs.flavorStyles || []).includes(style)
                              ? "✓ "
                              : "+ "}
                            {style}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  <label className="money-toggle">
                    <input
                      type="checkbox"
                      checked={prefs.moneySaver || false}
                      onChange={(e) =>
                        setPrefs({ ...prefs, moneySaver: e.target.checked })
                      }
                    />
                    <span>
                      <b>Money Saver mode</b>
                      <small>
                        Favor frozen and store-brand foods, economical proteins,
                        planned leftovers, and batch recipes. Great for frozen
                        ground turkey or a flavorful half-turkey,
                        half-70/30-beef blend.
                      </small>
                    </span>
                  </label>
                </section>
              )}
              {setupStep === 3 && (
                <div className="health-box">
                  <span>♡</span>
                  <div>
                    <h3>Health, allergies & dietary needs</h3>
                    <div className="rule-picker">
                      <b>Religious or ethical food rules</b>
                      <small>
                        Select every rule that applies independently of your
                        eating style.
                      </small>
                      <div>
                        {religiousRuleOptions.map((rule) => (
                          <button
                            type="button"
                            aria-pressed={(prefs.religiousRules || []).includes(
                              rule,
                            )}
                            className={
                              (prefs.religiousRules || []).includes(rule)
                                ? "selected"
                                : ""
                            }
                            key={rule}
                            onClick={() =>
                              setPrefs({
                                ...prefs,
                                religiousRules: (
                                  prefs.religiousRules || []
                                ).includes(rule)
                                  ? (prefs.religiousRules || []).filter(
                                      (item) => item !== rule,
                                    )
                                  : [...(prefs.religiousRules || []), rule],
                              })
                            }
                          >
                            {rule}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="rule-picker">
                      <b>Medical or ingredient restrictions</b>
                      <small>
                        These filter recipes but are not prescriptions. Follow
                        your clinician’s individualized instructions.
                      </small>
                      <div>
                        {medicalRestrictionOptions.map((rule) => (
                          <button
                            type="button"
                            aria-pressed={(
                              prefs.medicalRestrictions || []
                            ).includes(rule)}
                            className={
                              (prefs.medicalRestrictions || []).includes(rule)
                                ? "selected"
                                : ""
                            }
                            key={rule}
                            onClick={() =>
                              setPrefs({
                                ...prefs,
                                medicalRestrictions: (
                                  prefs.medicalRestrictions || []
                                ).includes(rule)
                                  ? (prefs.medicalRestrictions || []).filter(
                                      (item) => item !== rule,
                                    )
                                  : [
                                      ...(prefs.medicalRestrictions || []),
                                      rule,
                                    ],
                              })
                            }
                          >
                            {rule}
                          </button>
                        ))}
                      </div>
                    </div>
                    <label>
                      <b>Other cultural, ethical, or clinician-provided rule</b>
                      <textarea
                        rows={3}
                        value={prefs.customDietRule || ""}
                        onChange={(e) =>
                          setPrefs({ ...prefs, customDietRule: e.target.value })
                        }
                        placeholder="Describe the exact rule and any permitted exceptions."
                      />
                    </label>
                    <p>
                      Share only what you’re comfortable with. Flow uses this to
                      avoid unsuitable suggestions—not to diagnose or treat.
                    </p>
                    <label>
                      Allergies or foods you must avoid
                      <textarea
                        rows={2}
                        placeholder="Example: peanuts, shellfish, lactose…"
                        value={prefs.allergies}
                        onChange={(e) =>
                          setPrefs({ ...prefs, allergies: e.target.value })
                        }
                      />
                    </label>
                  </div>
                </div>
              )}
              {setupStep === 4 && (
                <div className="health-box">
                  <span>♡</span>
                  <div>
                    <h3>Health conditions or professional guidance</h3>
                    <p>
                      Share only what you are comfortable sharing. Flow uses
                      this to adjust general suggestions, not to diagnose or
                      treat.
                    </p>
                    <label>
                      Health conditions or guidance you follow
                      <textarea
                        rows={5}
                        placeholder="Example: diabetes, kidney condition, low sodium guidance, pregnancy, digestive issues…"
                        value={prefs.health}
                        onChange={(e) =>
                          setPrefs({ ...prefs, health: e.target.value })
                        }
                      />
                    </label>
                    {prefs.health && (
                      <div className="medical-note">
                        <b>We’ll keep these needs visible.</b> Review
                        therapeutic nutrition choices with a qualified clinician
                        or registered dietitian.
                      </div>
                    )}
                  </div>
                </div>
              )}
              {setupStep === 5 && (
                <section className="household-meal-setup">
                  <div className="household-heading">
                    <span>HOUSEHOLD</span>
                    <h3>Who will be eating these meals?</h3>
                    <p>
                      Flow will scale the plan and protect every person’s
                      allergies and absolute dislikes.
                    </p>
                  </div>
                  <div className="household-counts">
                    <label>
                      Adults
                      <select
                        value={householdAdults}
                        onChange={(e) =>
                          setPrefs({
                            ...prefs,
                            householdAdults: +e.target.value,
                            householdMembers: [],
                          })
                        }
                      >
                        {[1, 2, 3, 4, 5, 6, 7, 8].map((value) => (
                          <option key={value} value={value}>
                            {value}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Children
                      <select
                        value={householdChildren}
                        onChange={(e) =>
                          setPrefs({
                            ...prefs,
                            householdChildren: +e.target.value,
                            householdMembers: [],
                          })
                        }
                      >
                        {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((value) => (
                          <option key={value} value={value}>
                            {value}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <div className="household-taste-choice">
                    <b>
                      Does everyone generally like and avoid the same foods?
                    </b>
                    <div>
                      <button
                        className={
                          prefs.householdSameTastes !== false ? "selected" : ""
                        }
                        onClick={() =>
                          setPrefs({ ...prefs, householdSameTastes: true })
                        }
                      >
                        Yes, mostly the same
                      </button>
                      <button
                        className={
                          prefs.householdSameTastes === false ? "selected" : ""
                        }
                        onClick={() =>
                          setPrefs({ ...prefs, householdSameTastes: false })
                        }
                      >
                        No, tastes are different
                      </button>
                    </div>
                  </div>
                  {prefs.householdSameTastes === false && (
                    <div className="household-member-list">
                      {householdMembers.map((member, index) => (
                        <article key={`${member.ageGroup}-${index}`}>
                          <div>
                            <span>{member.ageGroup.toUpperCase()}</span>
                            <input
                              aria-label={`Name for ${member.ageGroup} ${index + 1}`}
                              value={member.name}
                              onChange={(e) =>
                                updateHouseholdMember(index, {
                                  name: e.target.value,
                                })
                              }
                            />
                          </div>
                          <label>
                            Foods they love
                            <textarea
                              rows={2}
                              value={member.likes}
                              onChange={(e) =>
                                updateHouseholdMember(index, {
                                  likes: e.target.value,
                                })
                              }
                              placeholder="Favorite foods, dishes, brands, textures…"
                            />
                          </label>
                          <label>
                            Foods they won’t eat
                            <textarea
                              rows={2}
                              value={member.dislikes}
                              onChange={(e) =>
                                updateHouseholdMember(index, {
                                  dislikes: e.target.value,
                                })
                              }
                              placeholder="Absolute dislikes…"
                            />
                          </label>
                          <label>
                            Allergies or unsafe foods
                            <textarea
                              rows={2}
                              value={member.allergies}
                              onChange={(e) =>
                                updateHouseholdMember(index, {
                                  allergies: e.target.value,
                                })
                              }
                              placeholder="Hard exclusions for this person…"
                            />
                          </label>
                        </article>
                      ))}
                    </div>
                  )}
                  <p className="household-safety-note">
                    <b>
                      One unsafe ingredient removes that recipe for everyone.
                    </b>{" "}
                    Personal likes guide ranking; optional toppings can stay
                    separate when tastes differ.
                  </p>
                </section>
              )}
              {setupStep === 6 && (
                <>
                  <div className="meal-controls">
                    <label>
                      Eating style
                      <select
                        value={prefs.style}
                        onChange={(e) =>
                          setPrefs({ ...prefs, style: e.target.value })
                        }
                      >
                        <option value="" disabled>
                          Choose an eating style
                        </option>
                        <option>Balanced & flexible</option>
                        <option>Higher protein</option>
                        <option>Vegetarian</option>
                        <option>Plant-forward</option>
                        <option>Simple familiar foods</option>
                      </select>
                    </label>
                    <label>
                      Meals per day
                      <select
                        value={prefs.mealsPerDay}
                        onChange={(e) =>
                          setPrefs({ ...prefs, mealsPerDay: +e.target.value })
                        }
                      >
                        <option value="0" disabled>
                          Choose meals per day
                        </option>
                        <option value="3">3 meals</option>
                        <option value="4">3 meals + snack</option>
                        <option value="5">3 meals + 2 snacks</option>
                      </select>
                    </label>
                  </div>
                </>
              )}
              {setupStep === 7 && (
                <>
                  <div className="meal-controls macro-goal-controls">
                    <label>
                      Body goal
                      <select
                        value={prefs.macroGoal || ""}
                        onChange={(e) =>
                          setPrefs({
                            ...prefs,
                            macroGoal: (e.target.value ||
                              undefined) as MealPrefs["macroGoal"],
                          })
                        }
                      >
                        <option value="" disabled>
                          Choose a goal
                        </option>
                        <option value="lose">Lose weight gradually</option>
                        <option value="maintain">Maintain</option>
                        <option value="gain">Build muscle</option>
                      </select>
                    </label>
                    <label>
                      Macro approach
                      <select
                        value={prefs.macroApproach || ""}
                        onChange={(e) =>
                          setPrefs({
                            ...prefs,
                            macroApproach: (e.target.value ||
                              undefined) as MealPrefs["macroApproach"],
                          })
                        }
                      >
                        <option value="" disabled>
                          Choose an approach
                        </option>
                        <option value="guided">Let Flow guide me</option>
                        <option value="high-protein">Higher protein</option>
                        <option value="lower-carb">Lower carbohydrate</option>
                        <option value="keto">Keto-style</option>
                        <option value="custom">Enter my own macros</option>
                      </select>
                    </label>
                    <label>
                      Current weight
                      <div className="weight-input">
                        <input
                          type="number"
                          min="1"
                          placeholder="Optional"
                          value={prefs.weight || ""}
                          onChange={(e) =>
                            setPrefs({
                              ...prefs,
                              weight: optionalNumber(e.target.value),
                            })
                          }
                        />
                        <select
                          value={prefs.weightUnit || ""}
                          onChange={(e) =>
                            setPrefs({
                              ...prefs,
                              weightUnit: (e.target.value || undefined) as
                                "lb" | "kg" | undefined,
                            })
                          }
                        >
                          <option value="" disabled>
                            Unit
                          </option>
                          <option>lb</option>
                          <option>kg</option>
                        </select>
                      </div>
                    </label>
                    <label>
                      Goal weight
                      <input
                        type="number"
                        min="1"
                        placeholder="Optional"
                        value={prefs.goalWeight || ""}
                        onChange={(e) =>
                          setPrefs({
                            ...prefs,
                            goalWeight: optionalNumber(e.target.value),
                          })
                        }
                      />
                    </label>
                    <label>
                      Goal date
                      <input
                        type="date"
                        min={new Date().toISOString().slice(0, 10)}
                        value={prefs.targetDate || ""}
                        onChange={(e) =>
                          setPrefs({
                            ...prefs,
                            targetDate: e.target.value || undefined,
                          })
                        }
                      />
                    </label>
                  </div>
                  <div className="personalization-grid">
                    <label>
                      Age
                      <input
                        aria-label="Age in years"
                        type="number"
                        min="18"
                        max="100"
                        value={prefs.age || ""}
                        onChange={(e) =>
                          setPrefs({
                            ...prefs,
                            age: +e.target.value || undefined,
                          })
                        }
                      />
                    </label>
                    <label>
                      Height
                      <div className="weight-input">
                        <input
                          aria-label="Height"
                          type="number"
                          min="1"
                          value={prefs.height || ""}
                          onChange={(e) =>
                            setPrefs({
                              ...prefs,
                              height: +e.target.value || undefined,
                            })
                          }
                        />
                        <select
                          aria-label="Height unit"
                          value={prefs.heightUnit || ""}
                          onChange={(e) =>
                            setPrefs({
                              ...prefs,
                              heightUnit: e.target.value as "in" | "cm",
                            })
                          }
                        >
                          <option value="" disabled>
                            Unit
                          </option>
                          <option value="in">inches</option>
                          <option value="cm">centimeters</option>
                        </select>
                      </div>
                    </label>
                    <label>
                      Daily work activity
                      <select
                        value={prefs.workActivity || "seated"}
                        onChange={(e) =>
                          setPrefs({
                            ...prefs,
                            workActivity: e.target
                              .value as MealPrefs["workActivity"],
                          })
                        }
                      >
                        <option value="seated">Mostly seated</option>
                        <option value="standing">Mostly standing</option>
                        <option value="light-labor">Light physical work</option>
                        <option value="manual-labor">Manual labor</option>
                      </select>
                    </label>
                    <label>
                      Exercise activity
                      <select
                        value={prefs.exerciseActivity || "light"}
                        onChange={(e) =>
                          setPrefs({
                            ...prefs,
                            exerciseActivity: e.target
                              .value as MealPrefs["exerciseActivity"],
                          })
                        }
                      >
                        <option value="none">None currently</option>
                        <option value="light">Light</option>
                        <option value="moderate">Moderate</option>
                        <option value="hard">Hard training</option>
                      </select>
                    </label>
                    <label>
                      Body description
                      <select
                        value={prefs.bodyComposition || "prefer-not-to-say"}
                        onChange={(e) =>
                          setPrefs({
                            ...prefs,
                            bodyComposition: e.target
                              .value as MealPrefs["bodyComposition"],
                          })
                        }
                      >
                        <option value="prefer-not-to-say">
                          Prefer not to say
                        </option>
                        <option value="average">Average muscle</option>
                        <option value="lower-muscle">Lower muscle</option>
                        <option value="high-muscle">Higher muscle</option>
                      </select>
                    </label>
                  </div>
                  {prefs.macroApproach === "custom" && (
                    <div className="custom-macros">
                      <label>
                        Protein (g)
                        <input
                          type="number"
                          min="0"
                          value={prefs.customProtein || ""}
                          onChange={(e) =>
                            setPrefs({
                              ...prefs,
                              customProtein: optionalNumber(e.target.value),
                            })
                          }
                        />
                      </label>
                      <label>
                        Carbohydrates (g)
                        <input
                          type="number"
                          min="0"
                          value={prefs.customCarbs || ""}
                          onChange={(e) =>
                            setPrefs({
                              ...prefs,
                              customCarbs: optionalNumber(e.target.value),
                            })
                          }
                        />
                      </label>
                      <label>
                        Fat (g)
                        <input
                          type="number"
                          min="0"
                          value={prefs.customFat || ""}
                          onChange={(e) =>
                            setPrefs({
                              ...prefs,
                              customFat: optionalNumber(e.target.value),
                            })
                          }
                        />
                      </label>
                    </div>
                  )}
                  <div className="macro-guide">
                    <span>
                      {nutritionTargets?.source === "user-entered"
                        ? "YOUR MANUAL TARGETS"
                        : "FLOW’S ESTIMATED DAILY TARGETS"}
                    </span>
                    <b>
                      {nutritionTargets
                        ? `${nutritionTargets.calories} calories · ${nutritionTargets.protein}g protein · ${nutritionTargets.carbs}g carbs · ${nutritionTargets.fat}g fat`
                        : proteinRange}
                    </b>
                    <p>
                      {nutritionTargets
                        ? `${nutritionTargets.method || "Manual values preserved"}. Fiber: ${nutritionTargets.fiber ?? "not calculated"}g. Sodium and potassium remain unavailable unless reliable recipe quantities provide them.`
                        : "Add age, height, current weight, and units for a personalized estimate. There isn’t one universal 100g protein rule."}{" "}
                      Health conditions, pregnancy, or therapeutic diets should
                      be reviewed with a clinician or dietitian.
                    </p>
                  </div>
                  {prefs.macroApproach === "keto" && (
                    <div className="nutrition-note">
                      <b>Keto-style selected</b>
                      <p>
                        Flow will emphasize very low-carbohydrate meals built
                        from your approved foods. Keto may require clinical
                        guidance for diabetes medicines, kidney or liver
                        conditions, pregnancy, or a history of disordered
                        eating.
                      </p>
                    </div>
                  )}
                  {targetDays > 0 && (
                    <div
                      className={`goal-date-summary ${paceNeedsCare ? "careful" : ""}`}
                    >
                      <span>YOUR GOAL TIMELINE</span>
                      <b>
                        {targetDays} days · {targetWeeks} weeks
                      </b>
                      <p>
                        {weightChange
                          ? `${weightChange.toFixed(1)} ${weightUnitLabel} total · about ${weeklyChange.toFixed(2)} ${weightUnitLabel} per week implied by that date.`
                          : "Add current and goal weight to see the weekly pace."}
                      </p>
                      {paceNeedsCare && (
                        <small>
                          That pace may be too aggressive for many people. Flow
                          will not crash-restrict meals; consider a later date
                          and review the goal with a qualified professional.
                        </small>
                      )}
                    </div>
                  )}
                </>
              )}
              {setupStep === 8 && (
                <section className="appliance-setup">
                  <div>
                    <span>YOUR KITCHEN</span>
                    <h3>What can you cook with?</h3>
                    <p>
                      Choose everything available. Flow will favor recipes and
                      methods that work with your actual appliances.
                    </p>
                  </div>
                  <div className="appliance-grid">
                    {kitchenAppliances.map((appliance) => (
                      <button
                        key={appliance}
                        className={
                          selectedAppliances.includes(appliance)
                            ? "selected"
                            : ""
                        }
                        onClick={() => toggleAppliance(appliance)}
                      >
                        {selectedAppliances.includes(appliance) ? "✓" : "+"}
                        <span>{appliance}</span>
                      </button>
                    ))}
                  </div>
                  <label>
                    <b>Anything else?</b>
                    <input
                      placeholder="Brand, specialty appliance, or cooking tool…"
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && e.currentTarget.value.trim()) {
                          e.preventDefault();
                          toggleAppliance(e.currentTarget.value.trim());
                          e.currentTarget.value = "";
                        }
                      }}
                    />
                    <small>
                      Type it and press Enter. Flow will save your exact
                      wording.
                    </small>
                  </label>
                  <label className="sweet-treat-choice">
                    <input
                      type="checkbox"
                      checked={prefs.sweetTreat || false}
                      onChange={(e) =>
                        setPrefs({ ...prefs, sweetTreat: e.target.checked })
                      }
                    />
                    <span>
                      <b>Add a sweet treat to my meal plan</b>
                      <small>
                        Flow adds one compatible treat per day when a safe match
                        exists—such as fruit, yogurt, baked treats, smoothies,
                        or a Ninja Creami option.
                      </small>
                    </span>
                  </label>
                </section>
              )}
              <div className="form-actions meal-form-actions">
                <button
                  className="secondary"
                  disabled={setupStep === 0}
                  onClick={() => setSetupStep((x) => Math.max(0, x - 1))}
                >
                  ← Back
                </button>
                <button
                  className="primary"
                  disabled={
                    (setupStep === 0 && !prefs.dietPattern) ||
                    (setupStep === 8 && !selectedAppliances.length)
                  }
                  onClick={() =>
                    setupStep < 8 ? setSetupStep((x) => x + 1) : save()
                  }
                >
                  {setupStep === 8 ? "✦ Build my meal flow" : "Continue →"}
                </button>
              </div>
            </div>
          </section>
        </>
      ) : (
        <>
          <section className="meal-overview">
            <div>
                <span>THIS WEEK’S APPROACH</span>
              <h2>{prefs.style}</h2>
              <p>
                Familiar foods ·{" "}
                {prefs.mealsPerDay === 3
                  ? "3 meals per day"
                  : prefs.mealsPerDay === 4
                    ? "3 meals + 1 snack per day"
                    : "3 meals + 2 snacks per day"}{" "}
                · workout-supportive
              </p>
            </div>
            <div>
              <span>BUILT AROUND</span>
              <b>{prefs.likes.slice(0, 4).join(" · ") || "Your preferences"}</b>
              <small>{prefs.dislikes.length} dislikes excluded</small>
            </div>
            <button onClick={() => setMode("setup")}>Edit preferences</button>
          </section>
          <section className="household-plan-summary">
            <span>PLANNING FOR</span>
            <h3>
              {householdSize} {householdSize === 1 ? "person" : "people"} ·{" "}
              {householdAdults} {householdAdults === 1 ? "adult" : "adults"}
              {householdChildren
                ? ` · ${householdChildren} ${householdChildren === 1 ? "child" : "children"}`
                : ""}
            </h3>
            <p>
              {prefs.householdSameTastes === false
                ? "Every household member’s allergies and absolute dislikes are treated as hard exclusions. Shared likes rank recipes; individual toppings can be served separately."
                : "Flow uses the shared household taste profile for every recipe."}{" "}
              Open any recipe to see its original yield and scale quantities for
              everyone eating.
            </p>
          </section>
          <section className="user-recipe-book">
            <button onClick={confirmWrittenSources}>Confirm existing written recipes for pantry calculations</button>
            <MealSavings state={data} preferences={prefs}
              request={(body,signal)=>fetch('/api/meals/optimize',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),signal})}
              onBudget={weeklyBudget=>{setPrefs(current=>({...current,weeklyBudget}));setData(current=>({...current,mealPrefs:{...(current.mealPrefs || prefs),weeklyBudget}}));}}
              onKeep={(slotId,keep)=>{const mealKeepLocks=keep ? [...new Set([...(prefs.mealKeepLocks || []),slotId])] : (prefs.mealKeepLocks || []).filter(key=>key!==slotId);setPrefs(current=>({...current,mealKeepLocks}));setData(current=>({...current,mealPrefs:{...(current.mealPrefs || prefs),mealKeepLocks}}));}}
              onBatch={batch=>{const mealBatchGroups=[...(prefs.mealBatchGroups || []).filter(group=>JSON.stringify(group)!==JSON.stringify(batch)),batch];setPrefs(current=>({...current,mealBatchGroups}));setData(current=>({...current,mealPrefs:{...(current.mealPrefs || prefs),mealBatchGroups}}));}}
              onConfirmed={next=>{const updated=next as MealPrefs;setPrefs(updated);setData(current=>({...current,mealPrefs:updated}));}}
              onLeftover={value=>{const record=value as NonNullable<Saved['mealSavingsLeftovers']>[number];setData(current=>({...current,mealSavingsLeftovers:[...(current.mealSavingsLeftovers || []).filter(item=>item.id!==record.id),record]}));}} />
            <div className="user-recipe-book-head">
              <div>
                <span>YOUR DIET-AWARE RECIPE BOOK</span>
                <h3>{prefs.dietPattern} recipes + My Recipes</h3>
                <p>
                  Search results and saved recipes are filtered to your current
                  eating style. Allergy and household rules are still checked
                  before recipes enter a plan.
                </p>
              </div>
              <button
                className="primary"
                onClick={() => setShowRecipeUpload((open) => !open)}
              >
                {showRecipeUpload ? "Close recipe form" : "＋ Upload my recipe"}
              </button>
            </div>
            {showRecipeUpload && (
              <div className="user-recipe-form">
                <label>
                  Recipe name
                  <input
                    value={userRecipe.title}
                    onChange={(e) =>
                      setUserRecipe({ ...userRecipe, title: e.target.value })
                    }
                    placeholder="My family’s chicken and rice"
                  />
                </label>
                <label>
                  Eating style
                  <select
                    value={userRecipe.diet}
                    onChange={(e) => {
                      const selected = dietPatterns.find((pattern) => pattern.name === e.target.value);
                      if (selected) setUserRecipe((current) => ({ ...current, diet: selected.name }));
                    }}
                  >
                    {dietPatterns.map(({ name }) => (
                      <option key={name}>{name}</option>
                    ))}
                  </select>
                </label>
                <label className="wide">
                  Ingredients with quantities
                  <textarea
                    rows={6}
                    value={userRecipe.ingredients}
                    onChange={(e) =>
                      setUserRecipe({
                        ...userRecipe,
                        ingredients: e.target.value,
                      })
                    }
                    placeholder={
                      "1 lb chicken breast\n1 cup dry rice\n2 cups broth"
                    }
                  />
                </label>
                <label className="wide">
                  Instructions — one step per line
                  <textarea
                    rows={6}
                    value={userRecipe.instructions}
                    onChange={(e) =>
                      setUserRecipe({
                        ...userRecipe,
                        instructions: e.target.value,
                      })
                    }
                    placeholder={
                      "Season and brown the chicken.\nCook the rice until tender.\nRest, slice, and serve."
                    }
                  />
                </label>
                <label>
                  Servings
                  <input
                    type="number"
                    min="1"
                    value={userRecipe.servings}
                    onChange={(e) =>
                      setUserRecipe({
                        ...userRecipe,
                        servings: +e.target.value || 1,
                      })
                    }
                  />
                </label>
                <label>
                  Prep minutes
                  <input
                    type="number"
                    min="0"
                    value={userRecipe.prepMinutesKnown ? userRecipe.prepMinutes : ""}
                    onChange={(e) =>
                      setUserRecipe({
                        ...userRecipe,
                        prepMinutes: +e.target.value || 0,
                        prepMinutesKnown: e.target.value !== "",
                      })
                    }
                  />
                </label>
                <label>
                  Cook minutes
                  <input
                    type="number"
                    min="0"
                    value={userRecipe.cookMinutesKnown ? userRecipe.cookMinutes : ""}
                    onChange={(e) =>
                      setUserRecipe({
                        ...userRecipe,
                        cookMinutes: +e.target.value || 0,
                        cookMinutesKnown: e.target.value !== "",
                      })
                    }
                  />
                </label>
                <label>
                  Calories / serving
                  <input
                    type="number"
                    min="0"
                    value={userRecipe.nutritionKnown.includes("calories") ? userRecipe.calories : ""}
                    onChange={(e) =>
                      setUserRecipe({
                        ...userRecipe,
                        calories: +e.target.value || 0,
                        nutritionKnown: e.target.value === "" ? userRecipe.nutritionKnown.filter(key => key !== "calories") : [...new Set([...userRecipe.nutritionKnown, "calories"])],
                      })
                    }
                  />
                </label>
                <label>
                  Protein (g)
                  <input
                    type="number"
                    min="0"
                    value={userRecipe.nutritionKnown.includes("protein") ? userRecipe.protein : ""}
                    onChange={(e) =>
                      setUserRecipe({
                        ...userRecipe,
                        protein: +e.target.value || 0,
                        nutritionKnown: e.target.value === "" ? userRecipe.nutritionKnown.filter(key => key !== "protein") : [...new Set([...userRecipe.nutritionKnown, "protein"])],
                      })
                    }
                  />
                </label>
                <label>
                  Carbs (g)
                  <input
                    type="number"
                    min="0"
                    value={userRecipe.nutritionKnown.includes("carbs") ? userRecipe.carbs : ""}
                    onChange={(e) =>
                      setUserRecipe({
                        ...userRecipe,
                        carbs: +e.target.value || 0,
                        nutritionKnown: e.target.value === "" ? userRecipe.nutritionKnown.filter(key => key !== "carbs") : [...new Set([...userRecipe.nutritionKnown, "carbs"])],
                      })
                    }
                  />
                </label>
                <label>
                  Fat (g)
                  <input
                    type="number"
                    min="0"
                    value={userRecipe.nutritionKnown.includes("fat") ? userRecipe.fat : ""}
                    onChange={(e) =>
                      setUserRecipe({
                        ...userRecipe,
                        fat: +e.target.value || 0,
                        nutritionKnown: e.target.value === "" ? userRecipe.nutritionKnown.filter(key => key !== "fat") : [...new Set([...userRecipe.nutritionKnown, "fat"])],
                      })
                    }
                  />
                </label>
                <label className="wide recipe-photo-upload">
                  Finished-dish photo (optional)
                  <input
                    type="file"
                    accept="image/*"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (file)
                        setUserRecipe({
                          ...userRecipe,
                          image: await prepareKitchenImage(file),
                        });
                    }}
                  />
                  {userRecipe.image && (
                    <img
                      src={userRecipe.image}
                      alt="Uploaded finished recipe preview"
                    />
                  )}
                </label>
                {userRecipeMessage && (
                  <p className="wide meal-log-message">{userRecipeMessage}</p>
                )}
                <button className="primary wide" onClick={saveUserRecipe}>
                  Save to My Recipes
                </button>
              </div>
            )}
            {(data.userRecipes || []).some((recipe) => !validateRecipe(recipe, restrictionProfile).allowed) && <p role="status">Some of your saved recipes need restriction or product-label review. They remain saved, but are not offered as compatible meals or groceries.</p>}
            {(data.userRecipes || []).filter(
              (recipe) =>
                validateRecipe(recipe, restrictionProfile).allowed &&
                (recipe.title + " " + recipe.ingredients.join(" "))
                  .toLowerCase()
                  .includes(recipeSearch.toLowerCase()),
            ).length > 0 && (
              <div className="my-recipe-grid">
                {(data.userRecipes || [])
                  .filter(
                    (recipe) =>
                      validateRecipe(recipe, restrictionProfile).allowed &&
                      (recipe.title + " " + recipe.ingredients.join(" "))
                        .toLowerCase()
                        .includes(recipeSearch.toLowerCase()),
                  )
                  .map((recipe) => (
                    <article key={recipe.id}>
                      {recipe.image ? (
                        <img
                          src={recipe.image}
                          alt={`Finished ${recipe.title}`}
                        />
                      ) : (
                        <div className="recipe-placeholder">FHF</div>
                      )}
                      <div>
                        <small>MY {recipe.diet.toUpperCase()} RECIPE</small>
                        <b>{recipe.title}</b>
                        <span>
                          {recipeFor(recipe.title, recipe.id).metadata.perServing.calories ?? "—"} cal · {recipeFor(recipe.title, recipe.id).metadata.perServing.protein ?? "—"}
                          g protein
                        </span>
                        <button
                          onClick={() =>
                            setActiveRecipe({
                              meal: recipe.title,
                              day: selectedMealDay,
                              slot: 0,
                              dateLabel: "My Recipes",
                              recipeId: recipe.id,
                            })
                          }
                        >
                          Open full recipe →
                        </button>
                      </div>
                    </article>
                  ))}
              </div>
            )}
          </section>
          <section
            className="live-recipe-library"
            aria-busy={liveRecipesLoading || recipeSearchPending}
            aria-describedby="recipe-library-help"
          >
            <div>
              <span>SEARCH DISHES, INGREDIENTS, CUISINES &amp; APPLIANCES</span>
              <h3>
                {liveRecipesLoading || recipeSearchPending
                  ? "Searching the recipe library…"
                  : recipeSearchResults.length
                    ? `${recipeSearchResults.length} ranked results`
                    : `${liveRecipes.length} source recipes loaded; review missing information`}
              </h3>
              <p id="recipe-library-help">
                Search naturally—“bourbon chicken,” “dinner with chicken and
                rice,” “Southern high-protein breakfast,” or “rice Instant Pot.”
              </p>
            </div>
            <div className="endless-plan-math">
              <b>{possibilityLabel}</b>
              <small>
                Plan #{planVersion + 1} · every result is checked against your
                settings
              </small>
            </div>
            <div className="recipe-library-search">
              <input
                type="search"
                aria-label="Search recipes"
                value={recipeSearch}
                onChange={(e) => setRecipeSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") searchRecipeLibrary();
                }}
                placeholder="Search dishes, ingredients, cuisine, appliance…"
              />
              <button
                onClick={() => searchRecipeLibrary(false)}
                disabled={recipeSearchPending || !recipeSearch.trim()}
              >
                Search recipes
              </button>
              <button
                onClick={() => {
                  setRecipeLibraryPage((page) => page + 1);
                  setPlanVersion((version) => version + 1);
                }}
                disabled={liveRecipesLoading}
              >
                Browse more recipes
              </button>
              {recipeSearchResults.length > 0 && recipeSearchHasMore && (
                <button
                  onClick={() => searchRecipeLibrary(true)}
                  disabled={recipeSearchPending}
                >
                  Load more matching recipes
                </button>
              )}
            </div>
            {recipeSearchMessage && (
              <p className="recipe-search-message" role="status">
                {recipeSearchMessage}
              </p>
            )}
            <button
              className="endless-regenerate"
              disabled={!selectedVideoMeals.length}
              onClick={() => {
                requestedPlanGeneration.current = true;
                setPrefs((current) => ({ ...current, mealSchedule: undefined, mealRecipeIds: {}, mealGroceryOverrides: [] }));
                setPlanVersion((version) => version + 1);
              }}
            >
              ✦ Create another completely different week
            </button>
            <small>
              Allergies, absolute dislikes, eating style, pantry-only rules,
              household restrictions, and selected appliances are applied before
              a result can enter your plan.
            </small>
          </section>
          {(recipeSearchResults.length > 0 || recipeSearchMessage) && (
            <section className="recipe-search-results">
              <div>
                <span>SEARCH RESULTS</span>
                <h3>Choose a recipe that fits</h3>
                <p>
                  {recipeSearchPending
                    ? "Checking titles, ingredients, diet, and safety rules…"
                    : `${visibleRecipeSearchResults.length} shown · ${safeRecipeSearchResults.length} of ${compatibleRecipeSearchResults.length} compatible results are complete enough to add to a plan.`}
                </p>
              </div>
              {!recipeSearchPending && compatibleRecipeSearchResults.length > 0 && (
                <div className="recipe-result-tools" aria-label="Filter and sort recipe results">
                  <div className="recipe-filter-chips" role="group" aria-label="Recipe result filters">
                    {([
                      ["all", "All matches"],
                      ["best", "Best matches"],
                      ["quick", "30 minutes or less"],
                      ["pantry", "Uses my pantry"],
                      ["saved", "Saved"],
                    ] as const).map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={recipeResultFilter === value}
                        onClick={() => setRecipeResultFilter(value)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <label>
                    Sort by
                    <select
                      value={recipeResultSort}
                      onChange={(event) => setRecipeResultSort(event.target.value as typeof recipeResultSort)}
                    >
                      <option value="relevance">Best fit</option>
                      <option value="fastest">Fastest first</option>
                      <option value="protein">Highest known protein</option>
                    </select>
                  </label>
                </div>
              )}
              {!recipeSearchPending && (
                <div className="recipe-result-grid" aria-live="polite">
                  {visibleRecipeSearchResults.map((recipe) => {
                    const completeness=recipeCompleteness(recipe);
                    const facts=recipeCardFacts(recipe);
                    const saved=favoriteRecipeIds.has(recipe.id);
                    return (
                    <article key={recipe.id}>
                      <div className="recipe-result-image">
                        <img
                          src={recipe.image}
                          alt={`Finished ${recipe.title}`}
                          loading="lazy"
                        />
                        <span className={`match-badge ${recipe.matchType || "broad"}`}>
                          {(recipe.matchType || "broad").toUpperCase()}
                        </span>
                      </div>
                      <div>
                        <div className="recipe-card-heading">
                          <small>{recipe.creator || recipe.cuisine}</small>
                          <button
                            type="button"
                            className="recipe-save-button"
                            aria-pressed={saved}
                            aria-label={`${saved ? "Remove" : "Save"} ${recipe.title}`}
                            onClick={() => toggleFavoriteRecipe(recipe)}
                          >
                            {saved ? "♥ Saved" : "♡ Save"}
                          </button>
                        </div>
                        <h4>{recipe.title}</h4>
                        <div className="recipe-card-facts" aria-label={`Recipe facts for ${recipe.title}`}>
                          <span>{facts.totalMinutes !== null ? `${facts.totalMinutes} min` : "Time unavailable"}</span>
                          <span>{recipe.servings ? `${recipe.servings} servings` : "Yield unavailable"}</span>
                          <span>{facts.protein !== null ? `${facts.protein}g protein` : "Protein unavailable"}</span>
                          <span>{facts.calories !== null ? `${facts.calories} kcal` : "Calories unavailable"}</span>
                        </div>
                        <p className="recipe-pantry-status">
                          {facts.pantry.total
                            ? facts.pantry.missing === 0
                              ? "✓ You listed every main ingredient"
                              : `${facts.pantry.owned} of ${facts.pantry.total} listed ingredients in your pantry`
                            : "Pantry comparison unavailable"}
                        </p>
                        <div className="recipe-context-badges">
                          <span>{prefs.dietPattern || "Your eating style"}</span>
                          <span>{recipe.videoId ? "Video" : "Written recipe"}</span>
                          {recipe.allergens?.slice(0, 2).map((allergen) => (
                            <span className="allergen" key={allergen}>Contains {allergen}</span>
                          ))}
                        </div>
                        <button className="recipe-review-button"
                          onClick={() =>
                            setActiveRecipe({
                              meal: recipe.title,
                              day: selectedMealDay,
                              slot: 0,
                              dateLabel: "Recipe search",
                              recipeId: recipe.id,
                            })
                          }
                        >
                          View full recipe
                        </button>
                        {recipePeriodControl(recipe)}
                        <button className="recipe-add-button"
                          onClick={() => addSearchedRecipe(recipe)}
                          disabled={!completeness.complete}
                          title={completeness.complete ? undefined : completeness.reason}
                        >
                          {requestedRecipeTitle === recipe.title
                            ? "✓ Added to selected day"
                            : completeness.complete
                              ? "Add this recipe + its missing groceries"
                              : "Complete recipe before adding"}
                        </button>
                        {hasAttributedRecipeSource(recipe.sourceUrl) ? (
                          <a href={recipe.sourceUrl} target="_blank" rel="noreferrer">
                            Original source ↗
                          </a>
                        ) : (
                          <small>Original creator source not available</small>
                        )}
                        {!completeness.complete && (
                          <small className="recipe-completeness-note">
                            {completeness.reason} You can review the source or import a complete version; Flow will not invent the missing information.
                          </small>
                        )}
                      </div>
                    </article>
                    );
                  })}
                  {visibleRecipeSearchResults.length === 0 && (
                    <div className="recipe-filter-empty" role="status">
                      <b>No recipes match this view yet.</b>
                      <p>Try another filter, broaden your search, or review your saved dietary and appliance settings.</p>
                      <button type="button" onClick={() => setRecipeResultFilter("all")}>Show all compatible matches</button>
                    </div>
                  )}
                </div>
              )}
              {!liveRecipesLoading &&
                recipeSearchResults.length > 0 &&
                compatibleRecipeSearchResults.length === 0 && (
                  <p className="no-safe-search-result">
                    Recipes were found, but none matched every active safety,
                    dietary, and appliance rule. Try a different search or edit
                    your preferences.
                  </p>
                )}
            </section>
          )}
          <section className="trending-section">
            <div className="trending-head">
              <div>
                <span>FRESH RECIPE DISCOVERY</span>
                <h3>Trending Now, chosen for you</h3>
                <p>
                  Complete creator-attributed recipes ranked for your eating
                  style, nutrition goal, pantry, likes, and budget—after
                  allergies, eating rules, dislikes, and appliances are
                  enforced.
                </p>
              </div>
              <b>{trendCategory}</b>
            </div>
            <div
              className="trend-category-strip"
              aria-label="Trending recipe categories"
            >
              {trendingRecipeCategories.map((category) => (
                <button
                  key={category}
                  aria-pressed={trendCategory === category}
                  onClick={() => loadTrendCategory(category)}
                  disabled={trendsLoading}
                >
                  {category}
                </button>
              ))}
            </div>
            {trendMessage && (
              <p className="trend-message" role="status">
                {trendMessage}
              </p>
            )}
            <div className="trend-grid">
              {personalizedTrendingRecipes.slice(0, 8).map(({ recipe, reasons }) => (
                <article key={recipe.id}>
                  <img
                    src={recipe.image}
                    alt={`Finished ${recipe.title}`}
                    loading="lazy"
                  />
                  <div>
                    <small>
                      {trendLabel(recipe)} ·{" "}
                      {recipe.creator || "Attributed source"}
                    </small>
                    <h4>{recipe.title}</h4>
                    <p>
                      {measuredIngredientCount(recipe)} measured ingredients ·{" "}
                      {recipe.instructions.length} steps ·{" "}
                      {recipe.servings || "Yield not listed"}{" "}
                      {recipe.servings ? "servings" : ""}
                    </p>
                    <div className="trend-badges">
                      <span>{prefs.dietPattern}</span>
                      {normalizeRecipeMetadata(recipe).videoMatches && <span>Verified matching video</span>}
                      {prefs.religiousRules?.includes("Halal") && (
                        <span>Verify halal certification by brand</span>
                      )}
                    </div>
                    <p className="trend-nutrition">
                      {normalizeRecipeMetadata(recipe).perServing.calories !== null
                        ? `${normalizeRecipeMetadata(recipe).perServing.calories} cal · `
                        : "Nutrition not available · "}
                      {normalizeRecipeMetadata(recipe).perServing.protein !== null
                        ? `${normalizeRecipeMetadata(recipe).perServing.protein}g protein`
                        : "confirm quantities to calculate"}
                    </p>
                    <div className="trend-actions">
                      <button
                        type="button"
                        aria-pressed={favoriteRecipeIds.has(recipe.id)}
                        onClick={() => toggleFavoriteRecipe(recipe)}
                      >
                        {favoriteRecipeIds.has(recipe.id) ? "♥ Saved" : "♡ Save recipe"}
                      </button>
                      <button
                        onClick={() =>
                          setActiveRecipe({
                            meal: recipe.title,
                            day: selectedMealDay,
                            slot:
                              mealPeriod(recipe) === "breakfast"
                                ? 0
                                : mealPeriod(recipe) === "lunch"
                                  ? 1
                                  : 2,
                            dateLabel: "Trending Now",
                            recipeId: recipe.id,
                          })
                        }
                      >
                        {normalizeRecipeMetadata(recipe).videoMatches
                          ? "Full recipe & video"
                          : "View full recipe"}
                      </button>
                      {recipePeriodControl(recipe)}
                      <button onClick={() => addSearchedRecipe(recipe)}>
                        {requestedRecipeTitle === recipe.title
                          ? "✓ Added"
                          : "Add to week + groceries"}
                      </button>
                      <button type="button" onClick={() => showRecipeGroceries(recipe)}>
                        Missing groceries
                      </button>
                      <a
                        href={recipe.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Creator source ↗
                      </a>
                    </div>
                    <small className="why-match">
                      Why this matches you: {reasons.join(" · ")}. It also
                      passed every active safety rule; popularity never
                      overrides those rules.
                    </small>
                  </div>
                </article>
              ))}
            </div>
            {!trendsLoading &&
              trendingRecipes.length > 0 &&
              safeTrendingRecipes.length === 0 && (
                <p className="no-safe-search-result">
                  Recipes were found, but none passed every active restriction.
                  Flow will not show an unsafe or prohibited trend.
                </p>
              )}
            <div className="recipe-importer">
              <div>
                <b>Import a recipe link</b>
                <small>
                  Paste TikTok, Instagram, YouTube, Pinterest, or a recipe page.
                  Flow preserves the creator and source and never downloads
                  their video.
                </small>
              </div>
              <div className="recipe-import-row">
                <input
                  type="url"
                  aria-label="Recipe link to import"
                  value={importUrl}
                  onChange={(e) => setImportUrl(e.target.value)}
                  placeholder="https://…"
                />
                <button
                  onClick={importRecipeLink}
                  disabled={importing || !importUrl.trim()}
                >
                  {importing ? "Importing…" : "Import recipe"}
                </button>
              </div>
              {importMessage && <p role="status">{importMessage}</p>}
              {importDraft && (
                <div className="import-review">
                  <label>
                    Recipe title
                    <input
                      value={importDraft.title}
                      onChange={(e) =>
                        setImportDraft({
                          ...importDraft,
                          title: e.target.value,
                        })
                      }
                    />
                  </label>
                  <label>
                    Original creator
                    <input
                      value={importDraft.creator}
                      onChange={(e) =>
                        setImportDraft({
                          ...importDraft,
                          creator: e.target.value,
                        })
                      }
                    />
                  </label>
                  <label className="wide">
                    Ingredients with quantities
                    <textarea
                      rows={5}
                      value={importDraft.ingredients.join("\n")}
                      onChange={(e) =>
                        setImportDraft({
                          ...importDraft,
                          ingredients: e.target.value
                            .split("\n")
                            .filter(Boolean),
                        })
                      }
                    />
                  </label>
                  <label className="wide">
                    Instructions, one step per line
                    <textarea
                      rows={5}
                      value={importDraft.instructions.join("\n")}
                      onChange={(e) =>
                        setImportDraft({
                          ...importDraft,
                          instructions: e.target.value
                            .split("\n")
                            .filter(Boolean),
                        })
                      }
                    />
                  </label>
                  <label>
                    Servings
                    <input
                      type="number"
                      min="1"
                      max="50"
                      value={importDraft.servings}
                      onChange={(e) =>
                        setImportDraft({
                          ...importDraft,
                          servings: Math.max(1, +e.target.value || 1),
                        })
                      }
                    />
                  </label>
                  <a
                    href={importDraft.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open original source ↗
                  </a>
                  <label className="wide import-confirm">
                    <input
                      type="checkbox"
                      checked={importConfirmed}
                      onChange={(e) => setImportConfirmed(e.target.checked)}
                    />{" "}
                    I reviewed the source, quantities, servings, allergens, and
                    instructions.
                  </label>
                  <button
                    className="primary wide"
                    disabled={
                      !importConfirmed ||
                      !importDraft.ingredients.length ||
                      !importDraft.instructions.length
                    }
                    onClick={saveImportedRecipe}
                  >
                    Save confirmed recipe privately
                  </button>
                </div>
              )}
            </div>
          </section>
          {(prefs.health || prefs.allergies) && (
            <div className="care-banner">
              <span>♡</span>
              <p>
                <b>Your care notes are active</b>
                <small>
                  {prefs.allergies && `Avoiding: ${prefs.allergies}. `}
                  {prefs.health &&
                    `Considering: ${prefs.health.trim().replace(/[.?!]+$/, "")}.`}{" "}
                  Please confirm medical nutrition choices with your care
                  professional.
                </small>
              </p>
            </div>
          )}
          {(prefs.pantry || prefs.mealIdeas) && (
            <section className="pantry-results">
              <span>GRANDMA FLOW’S KITCHEN NOTE</span>
              <h3>Let’s work with what you’ve got</h3>
              <p>
                {prefs.pantry
                  ? `Flow prioritizes the foods you confirmed without treating seasonings as meal components.`
                  : "Flow uses your idea only when a compatible recipe or sensible complete meal can support it."}
              </p>
              <div>
                <b>Recipe integrity first</b>
                <small>
                  Verified recipes keep their source ingredients and method
                  together. Pantry-built meals are labeled as FlowHF kitchen
                  recipes, not verified videos.
                </small>
              </div>
              <div>
                <b>Video labels mean something</b>
                <small>
                  A video is shown only when the exact displayed recipe has a
                  matching source video. Written recipes remain clearly labeled.
                </small>
              </div>
              {prefs.learnSpices && (
                <div className="recipe-card">
                  <b>Grandma Flow’s flavor lesson</b>
                  <small>
                    Seasonings stay in the flavor layer—not the protein,
                    vegetable, or starch slot—and recipes provide measured
                    guidance when available.
                  </small>
                </div>
              )}
            </section>
          )}
          {allSimplePantryOptions.length > 0 && (
            <section className="basic-pantry-combos">
              <span>ALL SIMPLE MEALS FROM WHAT YOU HAVE</span>
              <h3>
                {allSimplePantryOptions.length} sensible combinations ready for
                your plan
              </h3>
              <div>
                {allSimplePantryOptions.map((option) => (
                  <article key={option.title}>
                    <b>{option.title}</b>
                    <small>{option.required.join(" + ")}</small>
                  </article>
                ))}
              </div>
              <p>
                These familiar pairings are suggestions, not verified recipes.
                Calendar meals need an exact written recipe and a confirmed meal
                period. Unknown quantities need review; missing food is never treated as pantry
                inventory.
              </p>
            </section>
          )}
          {pantryItems.length > 0 && (
            <section className="pantry-priority">
              <div>
                <span>
              {prefs.pantryOnly === true
                    ? "PANTRY-ONLY PLAN"
                    : "EXPANDED PLAN"}
                </span>
                <h3>
                  {prefs.pantryOnly === true
                    ? "Exact recipes from only what you listed"
                    : "Additional ingredients included"}
                </h3>
                <p>
                  {prefs.pantryOnly === true
                    ? `Flow only shows verified video recipes when your kitchen list contains every required ingredient—without quietly adding foods.`
                    : `This optional version adds useful ingredients. Everything missing appears in the grocery list below.`}
                </p>
              </div>
              <div className="pantry-plan-actions">
                {prefs.pantryOnly !== true && (
                  <button
                    onClick={() => {
                      const next = { ...prefs, pantryOnly: true };
                      setPrefs(next);
                      setData({ ...data, mealPrefs: next });
                      setShowGrocery(false);
                    }}
                  >
                    Use only what I have
                  </button>
                )}
                <button
                  className={prefs.pantryOnly === true ? "primary" : ""}
                  onClick={() => {
                    if (prefs.pantryOnly === true) {
                      const next = { ...prefs, pantryOnly: false };
                      setPrefs(next);
                      setData({ ...data, mealPrefs: next });
                      setShowGrocery(true);
                    } else setPlanVersion((v) => v + 1);
                  }}
                >
                  {prefs.pantryOnly === true
                    ? "Make a plan with new ingredients + grocery list"
                    : "Make a different expanded plan"}
                </button>
                {prefs.pantryOnly === true && (
                  <button onClick={() => setPlanVersion((v) => v + 1)}>
                    Create different pantry meals
                  </button>
                )}
              </div>
            </section>
          )}
          {prefs.pantryOnly === true &&
            pantryItems.length > 0 &&
            selectedVideoMeals.length === 1 && (
              <section className="repeat-meal-notice">
                <span>ONE COMPLETE MATCH</span>
                <h3>Repeating this meal on purpose</h3>
                <p>
                  {selectedVideoMeals[0].title} is currently the only complete
                  recipe that uses only your listed kitchen ingredients while
                  respecting every restriction. Flow repeats it rather than
                  inventing missing groceries.
                </p>
                <button
                  className="primary"
                  onClick={() => {
                    const next = { ...prefs, pantryOnly: false };
                    setPrefs(next);
                    setData({ ...data, mealPrefs: next });
                    setShowGrocery(true);
                  }}
                >
                  Add variety + build my grocery list
                </button>
              </section>
            )}
          {prefs.pantryOnly === true &&
            pantryItems.length > 0 &&
            selectedVideoMeals.length === 0 && (
              <section className="no-video-pantry-match">
                <span>NO COMPLETE PANTRY MEAL YET</span>
                <h3>
                  There isn’t enough information for a complete safe recipe.
                </h3>
                <p>
                  Your ingredients may still work as components, but Flow cannot
                  honestly call them a complete meal while meeting every allergy
                  and dietary rule. Add more kitchen items, or let Flow choose
                  the closest compatible recipes and list only what is missing.
                </p>
                <div className="empty-plan-actions">
                  <button
                    onClick={() => {
                      setMode("setup");
                      setSetupStep(2);
                    }}
                  >
                    Add more kitchen ingredients
                  </button>
                  <button
                    className="primary"
                    onClick={() => {
                      const next = { ...prefs, pantryOnly: false };
                      setPrefs(next);
                      setData({ ...data, mealPrefs: next });
                      setShowGrocery(true);
                    }}
                  >
                    Add variety + grocery list
                  </button>
                </div>
              </section>
            )}
          {prefs.pantryOnly !== true && selectedVideoMeals.length === 0 && (
            <section className="no-video-pantry-match">
              <span>NO SAFE SHARED MATCH</span>
              <h3>
                No exact-video recipe currently fits every household
                restriction.
              </h3>
              <p>
                Flow will not ignore an allergy, absolute dislike, eating style,
                or keto selection to fill the calendar. Edit household
                preferences to review the hard exclusions.
              </p>
              <button
                className="primary"
                onClick={() => {
                  setMode("setup");
                  setSetupStep(5);
                }}
              >
                Review household preferences
              </button>
            </section>
          )}
          <section className="grocery-spotlight">
            <div className="grocery-spotlight-icon">▤</div>
            <div className="grocery-spotlight-copy">
                <span>GROCERY &amp; STORE TOOLS</span>
                <h3>{prefs.pantryOnly === true ? "Your kitchen-first shopping list" : "Your week and shopping list"}</h3>
              <p>
                Choose whether Flow should use only your kitchen or add missing
                ingredients with a consolidated list, estimated cost, and store
                options.
              </p>
              <small>
                Liked foods are recommendations only. They stay on the shopping
                list unless you also entered them in your kitchen inventory.
              </small>
            </div>
            <div className="grocery-spotlight-stats">
              <div>
                <b>{groceryItems.length}</b>
                <small>items to buy</small>
              </div>
              <div>
                <b>
                  {estimatedTotal===null?planningBillLabel:priceLabel(estimatedTotal)}
                </b>
                <small>planning range</small>
              </div>
            </div>
            <div className="grocery-spotlight-actions">
              <button
                className={prefs.pantryOnly !== true ? "primary" : ""}
                onClick={() => {
                  const next = { ...prefs, pantryOnly: false };
                  setPrefs(next);
                  setData({ ...data, mealPrefs: next });
                  setShowGrocery(true);
                  setTimeout(
                    () =>
                      document.getElementById("grocery-tools")?.scrollIntoView({
                        behavior: "smooth",
                        block: "start",
                      }),
                    50,
                  );
                }}
              >
                Make my grocery list
              </button>
              <button
                className={prefs.pantryOnly === true ? "selected" : ""}
                onClick={() => {
                  const next = { ...prefs, pantryOnly: true };
                  setPrefs(next);
                  setData({ ...data, mealPrefs: next });
                  setShowGrocery(false);
                }}
              >
                Use only what I have
              </button>
            </div>
          </section>
          {quarantinedMeals.length > 0 && <section className="recipe-search-message" role="status">
            <h3>{quarantinedMeals.length} saved meal slots need review</h3>
            <p>Your original meals are still saved. They are excluded from recipes and groceries until compatible or explicitly replaced.</p>
            <ul>{quarantinedMeals.map((item) => <li key={`${item.day}:${item.slot}`}>Day {item.day + 1}, {mealSlotName(item.slot).toLowerCase()}: {item.reason}
              {item.reason.startsWith('Meal period not confirmed') && <button onClick={()=>confirmSavedMealPeriod(item)}>Confirm {item.title} as {MEAL_PERIODS[Math.min(item.slot,3)]}</button>}
            </li>)}</ul>
          </section>}
          <section className="meal-calendar-controls">
            <div>
              <span>MEAL PLAN VIEW</span>
              <h3>
                {calendarView === "day"
                  ? dateLabel(dateForWeekday(selectedMealDay), true)
                  : calendarView === "week"
                    ? `${dateForWeekday(0).toLocaleDateString(undefined, { month: "short", day: "numeric" })}–${dateForWeekday(6).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`
                    : monthName}
              </h3>
            </div>
            <div className="calendar-view-tabs">
              {(["day", "week", "month"] as const).map((view) => (
                <button
                  key={view}
                  className={calendarView === view ? "selected" : ""}
                  onClick={() => setCalendarView(view)}
                >
                  {view[0].toUpperCase() + view.slice(1)}
                </button>
              ))}
            </div>
            {calendarView === "day" && (
              <div className="day-navigation">
                <button
                  disabled={selectedMealDay === 0}
                  onClick={() =>
                    setSelectedMealDay((day) => Math.max(0, day - 1))
                  }
                >
                  ← Previous day
                </button>
                <b>{dateLabel(dateForWeekday(selectedMealDay))}</b>
                <button
                  disabled={selectedMealDay === 6}
                  onClick={() =>
                    setSelectedMealDay((day) => Math.min(6, day + 1))
                  }
                >
                  Next day →
                </button>
              </div>
            )}
          </section>
          <section className="off-plan-meal-log">
            <div className="off-plan-meal-head">
              <div>
                <span>ATE SOMETHING DIFFERENT?</span>
                <h3>Log your own meal</h3>
                <p>
                  Plans can bend. Add what you actually ate and Flow will count
                  it with today’s macros—no “good” or “bad” labels.
                </p>
              </div>
              <button
                className="primary"
                onClick={() => setShowMealLogger((open) => !open)}
              >
                {showMealLogger ? "Close logger" : "＋ Add my meal"}
              </button>
            </div>
            {showMealLogger && (
              <div className="off-plan-meal-form">
                <label className="meal-photo-scan">
                  <b>Scan a meal photo</b>
                  <small>Scanning sends this photo to OpenRouter and its model provider. Their retention policies apply. Avoid sensitive information; review estimates before saving.</small>
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    disabled={mealScanning}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) scanMealPhoto(file);
                    }}
                  />
                  <small>
                    {mealScanning
                      ? "Analyzing visible foods and portions…"
                      : "Take a photo or choose one. Flow estimates the dish, portions, and macros; you correct anything it gets wrong."}
                  </small>
                  {mealPhoto && (
                    <img src={mealPhoto} alt="Meal being analyzed" />
                  )}
                </label>
                <label>
                  Meal or dish name
                  <input
                    maxLength={120}
                    aria-invalid={!mealLog.name.trim()}
                    value={mealLog.name}
                    onChange={(e) =>
                      setMealLog({ ...mealLog, name: e.target.value })
                    }
                    placeholder="Chicken and rice bowl"
                  />
                  {!mealLog.name.trim() && (
                    <small className="field-error">
                      A meal name is required.
                    </small>
                  )}
                </label>
                <label className="meal-ingredient-entry">
                  What was in it?
                  <textarea
                    rows={4}
                    value={mealLog.ingredients}
                    onChange={(e) =>
                      setMealLog({ ...mealLog, ingredients: e.target.value })
                    }
                    placeholder={
                      "1 chicken breast\n1 cup rice\n0.5 avocado\n1 tablespoon sauce"
                    }
                  />
                  <small>
                    Every photo estimate is editable. Correct ingredients and
                    amounts here; package labels always win.
                  </small>
                </label>
                <label>
                  Recipe servings
                  <input
                    type="number"
                    min="1"
                    max="24"
                    step="1"
                    value={mealLog.servings}
                    onChange={(e) =>
                      setMealLog({
                        ...mealLog,
                        servings: Number(e.target.value),
                      })
                    }
                  />
                </label>
                <button
                  className="estimate-macros"
                  onClick={estimateMealMacros}
                >
                  ✦ Recalculate from corrected ingredients
                </button>
                <div className="macro-entry-grid">
                  <label>
                    Calories
                    <input
                      type="number"
                      min="0"
                      max="10000"
                      value={mealLog.calories || ""}
                      onChange={(e) =>
                        setMealLog({
                          ...mealLog,
                          calories: Number(e.target.value),
                        })
                      }
                    />
                  </label>
                  <label>
                    Protein (g)
                    <input
                      type="number"
                      min="0"
                      max="1000"
                      value={mealLog.protein || ""}
                      onChange={(e) =>
                        setMealLog({
                          ...mealLog,
                          protein: Number(e.target.value),
                        })
                      }
                    />
                  </label>
                  <label>
                    Carbs (g)
                    <input
                      type="number"
                      min="0"
                      max="2000"
                      value={mealLog.carbs || ""}
                      onChange={(e) =>
                        setMealLog({
                          ...mealLog,
                          carbs: Number(e.target.value),
                        })
                      }
                    />
                  </label>
                  <label>
                    Fat (g)
                    <input
                      type="number"
                      min="0"
                      max="1000"
                      value={mealLog.fat || ""}
                      onChange={(e) =>
                        setMealLog({ ...mealLog, fat: Number(e.target.value) })
                      }
                    />
                  </label>
                </div>
                {!mealNutritionValid && (
                  <p className="field-error">
                    Nutrition values cannot be negative or outside realistic
                    supported ranges.
                  </p>
                )}
                <label className="macro-source-choice">
                  Macro source
                  <select
                    value={mealLog.source}
                    onChange={(e) =>
                      setMealLog({
                        ...mealLog,
                        source: e.target.value as OffPlanMeal["source"],
                      })
                    }
                  >
                    <option value="flow-estimate">Flow/photo estimate</option>
                    <option value="label">
                      Package, restaurant, or recipe label
                    </option>
                  </select>
                </label>
                <label>
                  Optional note
                  <input
                    value={mealLog.notes}
                    onChange={(e) =>
                      setMealLog({ ...mealLog, notes: e.target.value })
                    }
                    placeholder="Half the sauce, shared fries…"
                  />
                </label>
                {mealLogMessage && (
                  <p className="meal-log-message" role="status">
                    {mealLogMessage}
                  </p>
                )}
                <button
                  className="primary save-off-plan-meal"
                  disabled={!mealLogValid}
                  onClick={saveOffPlanMeal}
                >
                  Add corrected meal to today
                </button>
              </div>
            )}
            {(data.offPlanMeals || []).filter(
              (meal) =>
                meal.date.slice(0, 10) ===
                new Date().toISOString().slice(0, 10),
            ).length > 0 && (
              <div className="today-macro-log">
                <div>
                  <span>TODAY’S FLEXIBLE MEALS</span>
                  <b>
                    {(data.offPlanMeals || [])
                      .filter(
                        (meal) =>
                          meal.date.slice(0, 10) ===
                          new Date().toISOString().slice(0, 10),
                      )
                      .reduce((sum, meal) => sum + meal.calories, 0)}{" "}
                    cal
                  </b>
                </div>
                {(data.offPlanMeals || [])
                  .filter(
                    (meal) =>
                      meal.date.slice(0, 10) ===
                      new Date().toISOString().slice(0, 10),
                  )
                  .map((meal) => (
                    <article key={meal.id}>
                      <div>
                        <b>{meal.name}</b>
                        <small>
                          {meal.source === "label"
                            ? "Label values"
                            : "Flow estimate"}{" "}
                          · {meal.servings}{" "}
                          {meal.servings === 1 ? "serving" : "servings"}
                        </small>
                      </div>
                      <p>
                        <b>{meal.calories}</b> cal · <b>{meal.protein}g</b>{" "}
                        protein · {meal.carbs}g carbs · {meal.fat}g fat
                      </p>
                    </article>
                  ))}
              </div>
            )}
          </section>
          <div className={`meal-week ${calendarView}-meal-view`}>
            {calendarEntries.map(({ meals, day, monthDay, date }) => (
              <article key={monthDay}>
                <div className="meal-day">
                  <span>
                    {calendarView === "month"
                      ? `${["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"][day]} · ${monthDay}`
                      : date
                          .toLocaleDateString(undefined, {
                            weekday: "short",
                            month: "short",
                            day: "numeric",
                          })
                          .toUpperCase()}
                  </span>
                  <b>
                    {day === 1 || day === 5
                      ? "Recovery Day"
                      : "Daily Meal Flow"}
                  </b>
                  <small>{day === 1 ? "Rest & restore" : "Training day"}</small>
                </div>
                <div className="meal-list">
                  {meals
                    .slice(
                      0,
                      mealSlots +
                        (prefs.sweetTreat && sweetTreatTitles.length ? 1 : 0),
                    )
                    .map((meal, j) => {
                      const temporaryMeal=mealOverlay(data,localDateKey(date),j);
                      if(temporaryMeal) return <div key={`temporary-${temporaryMeal.event.id}-${j}`} className="unfilled-meal-slot"><span>{mealSlotName(j)} · temporary</span><b>{temporaryMeal.status==='skipped' ? 'Meal skipped' : temporaryMeal.status==='pantry' ? temporaryMeal.recipe?.title : temporaryMeal.name || 'Meal period adjusted'}</b><small>{temporaryMeal.notice}</small>{temporaryMeal.status==='pantry' && <button onClick={()=>setActiveRecipe({meal:temporaryMeal.recipe!.title,recipeId:temporaryMeal.recipe!.id,day,slot:j,dateLabel:dateLabel(date,true)})}>View full recipe</button>}</div>;
                      if (!meal) return (
                        <div key={`unfilled-${j}`} className="unfilled-meal-slot">
                          <span>{mealSlotName(j)}</span>
                          <b>No compatible meal for this slot yet</b>
                          <small>Add kitchen ingredients or allow a grocery-supported plan. Flow will not move a lunch or dinner into breakfast to fill the gap.</small>
                        </div>
                      );
                      const cardRecipe = recipeFor(meal, prefs.mealRecipeIds?.[`${day}:${j}`]);
                      return (
                        <div key={`${meal}-${j}`}>
                          {cardRecipe.imageUrl && (
                            <img
                              className="meal-photo-thumb"
                              src={cardRecipe.imageUrl}
                              alt={`Finished ${meal}`}
                              loading="lazy"
                            />
                          )}
                          <span>{mealSlotName(j)}</span>
                          <b>{meal}</b>
                          {cardRecipe.verifiedVideo ? (
                            <em className="meal-video-badge">
                              ▶ Exact cooking video
                            </em>
                          ) : cardRecipe.imageUrl ? (
                            <em className="meal-visual-badge">
                              ● Exact recipe photo
                            </em>
                          ) : (
                            <em className="meal-visual-badge">
                              ✓ Step-by-step recipe
                            </em>
                          )}
                          <small>
                            {cardRecipe.metadata.prepMinutes !== null
                              ? `${cardRecipe.prepMinutes} min prep`
                              : "prep time unavailable"}{" "}
                            ·{" "}
                            {cardRecipe.metadata.cookMinutes !== null
                              ? `${cardRecipe.cookMinutes} min cook`
                              : "cook time unavailable"}{" "}
                            ·{" "}
                            {cardRecipe.metadata.perServing.protein !== null
                              ? `${cardRecipe.proteinEstimate}g protein`
                              : "nutrition unavailable"}
                          </small>
                          <div className="meal-actions">
                            <button
                              className="open-full-recipe"
                              onClick={() => {
                                setActiveRecipe({
                                  meal,
                                  day,
                                  slot: j,
                                  dateLabel: dateLabel(date, true),
                                  recipeId: prefs.mealRecipeIds?.[`${day}:${j}`],
                                });
                                setRecipeGuideStep(0);
                                setRecipeGuidePlaying(false);
                              }}
                            >
                              {cardRecipe.verifiedVideo
                                ? "Full recipe & video →"
                                : "View full recipe →"}
                            </button>
                            {selectedVideoMeals.length > 1 ? (
                              <button
                                className="swap-meal-button"
                                aria-label={`Swap only ${meal}`}
                                onClick={() => swapMeal(day, j)}
                              >
                                ↻ <span>Swap only this meal</span>
                              </button>
                            ) : (
                              <span className="repeat-meal-chip">
                                No safe swap
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                </div>
              </article>
            ))}
          </div>
          {(prefs.pantryOnly !== true || prefs.groceryScope?.kind === "recipe") && (
            <section className="grocery-builder" id="grocery-tools">
              <div>
                <span>OPTIONAL GROCERY HELPER</span>
                <h3>{prefs.groceryScope?.kind === "recipe" ? "Missing ingredients for this recipe only" : "Want a list for what you’re missing?"}</h3>
                <p>
                  Flow keeps pantry ingredients off the list and estimates the
                  remaining basics.
                </p>
                {prefs.groceryScope?.kind === "recipe" && <>
                  <p>{scopeMissing ? "The selected recipe could not be restored. No unrelated ingredients have been substituted." : !scopedRecipeSafety?.allowed ? scopedRecipeSafety?.notices.join(" ") || "The selected recipe conflicts with your current restrictions and is excluded from this basket." : scopedRecipe?.title}. Your pantry planning preference has not changed.</p>
                  {scopedRecipeSafety?.allowed && <p>Original yield: {scopedRecipe?.servings || "Unknown"} · Selected servings: {householdSize}. Known compatible pantry quantities are subtracted once.</p>}
                  <button onClick={() => setPrefs((current) => ({ ...current, groceryScope: { kind: "plan" } }))}>Show groceries for my scheduled plan instead</button>
                </>}
                <p>Only compatible units combine. Mass and volume are not interchanged. Pantry items without quantities need confirmation and remain on the list.</p>
                {groceryBasket.notices.map((notice) => <p role="status" key={notice}>{notice}</p>)}
                {groceryBasket.items.filter((item) => item.state === "unknown").map((item) => <p key={item.id}>{item.key}: {item.notice}</p>)}
              </div>
              {!showGrocery ? (
                <div className="grocery-actions">
                  <button
                    className="primary"
                    onClick={() => setShowGrocery(true)}
                  >
                    Yes, make my list
                  </button>
                  <button onClick={() => setShowGrocery(false)}>Not now</button>
                </div>
              ) : (
                <div className="grocery-panel">
                  <div className="grocery-category">
                    <h4>Foods &amp; main ingredients</h4>
                    {groceryFoods.length ? (
                      <ul>
                        {groceryFoods.map((item) => {
                          const key = normalizeIngredientName(item),
                            checked = groceryIsChecked(groceryRow(item), prefs.groceryChecked || []);
                          return (
                            <li key={key}>
                              <label>
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    setPrefs((current) => ({
                                      ...current,
                                      groceryChecked: toggleGroceryChecked(groceryRow(item), current.groceryChecked || []),
                                    }))
                                  }
                                />
                                <span>{item}</span>
                              </label>
                            </li>
                          );
                        })}
                      </ul>
                    ) : (
                      <p>Nothing missing in this category.</p>
                    )}
                  </div>
                  <div className="grocery-category seasoning-list">
                    <h4>Seasonings, herbs &amp; sauces</h4>
                    {grocerySeasonings.length ? (
                      <ul>
                        {grocerySeasonings.map((item) => {
                          const key = normalizeIngredientName(item),
                            checked = groceryIsChecked(groceryRow(item), prefs.groceryChecked || []);
                          return (
                            <li key={key}>
                              <label>
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    setPrefs((current) => ({
                                      ...current,
                                      groceryChecked: toggleGroceryChecked(groceryRow(item), current.groceryChecked || []),
                                    }))
                                  }
                                />
                                <span>{item}</span>
                              </label>
                            </li>
                          );
                        })}
                      </ul>
                    ) : (
                      <p>No seasonings missing.</p>
                    )}
                  </div>
                  <div className="store-choice">
                    <b>How should Flow compare stores?</b>
                    <button onClick={useLocation}>Share my location</button>
                    <button
                      onClick={() =>
                        setPrefs({ ...prefs, locationChoice: "store" })
                      }
                    >
                      I’ll choose my store
                    </button>
                  </div>
                  <div className="manual-location-search">
                    <label htmlFor="grocery-location">ZIP code or city and state</label>
                    <div>
                      <input id="grocery-location" autoComplete="postal-code" maxLength={120} placeholder="60614 or Chicago, IL" value={manualLocationDraft} onChange={event=>setManualLocationDraft(event.target.value)} />
                      <button disabled={manualLocationDraft.trim().length<3} onClick={()=>setPrefs(current=>({...current,locationChoice:"location",coordinates:undefined,manualLocation:manualLocationDraft.trim()}))}>Find nearby stores</button>
                    </div>
                    <small>Use this when you do not want to share precise device location.</small>
                  </div>
                  {prefs.locationChoice === "store" && (
                    <div className="favorite-store-editor">
                      <label htmlFor="favorite-store">
                        Add a favorite store
                      </label>
                      <div>
                        <input
                          id="favorite-store"
                          placeholder="Walmart, Aldi, Kroger…"
                          value={favoriteStoreDraft}
                          onChange={(e) =>
                            setFavoriteStoreDraft(e.target.value)
                          }
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              const name = favoriteStoreDraft.trim();
                              if (
                                name &&
                                !prefs.favoriteStores?.some(
                                  (item) =>
                                    item.toLowerCase() === name.toLowerCase(),
                                )
                              )
                                setPrefs({
                                  ...prefs,
                                  favoriteStores: [
                                    ...(prefs.favoriteStores || []),
                                    name,
                                  ],
                                });
                              setFavoriteStoreDraft("");
                            }
                          }}
                        />
                        <button
                          disabled={!favoriteStoreDraft.trim()}
                          onClick={() => {
                            const name = favoriteStoreDraft.trim();
                            if (
                              name &&
                              !prefs.favoriteStores?.some(
                                (item) =>
                                  item.toLowerCase() === name.toLowerCase(),
                              )
                            )
                              setPrefs({
                                ...prefs,
                                favoriteStores: [
                                  ...(prefs.favoriteStores || []),
                                  name,
                                ],
                              });
                            setFavoriteStoreDraft("");
                          }}
                        >
                          Add store
                        </button>
                      </div>
                      <ul>
                        {(prefs.favoriteStores || []).map((store) => (
                          <li key={store}>
                            {store}
                            <button
                              aria-label={`Remove ${store} from favorite stores`}
                              onClick={() =>
                                setPrefs({
                                  ...prefs,
                                  favoriteStores: (
                                    prefs.favoriteStores || []
                                  ).filter((item) => item !== store),
                                })
                              }
                            >
                              Remove
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {locationMessage && (
                    <p className="location-note">{locationMessage}</p>
                  )}
                  {prefs.coordinates && (
                    <div className="location-confirmation">
                      <div>
                        <span>LOCATION USED</span>
                        <b>{detectedArea || "Current device location"}</b>
                        <small>
                          {prefs.coordinates.accuracy
                            ? `Device accuracy: approximately ${Math.round(prefs.coordinates.accuracy)} meters. `
                            : ""}
                          Store distance is calculated from these coordinates.
                        </small>
                      </div>
                      <button onClick={useLocation}>
                        Refresh precise location
                      </button>
                    </div>
                  )}
                  {prefs.locationChoice === "location" &&
                    !storesLoading &&
                    !localStores.length && (
                      <div className="local-store-unavailable">
                        <span>LIVE STORE DATA UNAVAILABLE</span>
                        <h3>Flow won’t substitute generic stores</h3>
                        <p>
                          The precise location is saved, but a verified store
                          list could not be loaded. Open the exact-location map
                          search below or retry; national examples will not be
                          labeled as nearby.
                        </p>
                        <div>
                          <a
                            href={mapSearchUrl}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Search grocery stores at this location ↗
                          </a>
                          <button onClick={useLocation}>
                            Retry store lookup
                          </button>
                        </div>
                      </div>
                    )}
                  {(storesLoading ||
                    localStores.length > 0 ||
                    prefs.locationChoice !== "location") && (
                    <>
                      <div className="store-results">
                        <div className="store-results-head">
                          <div>
                            <span>
                              {localStores.length
                                ? "SPECIFIC NEARBY LOCATIONS"
                                : "STORE PLANNING ESTIMATES"}
                            </span>
                            <h3>
                              {storesLoading
                                ? "Finding grocery stores near you…"
                                : storeEstimates.length
                                  ? "Choose a store to confirm package prices"
                                  : "No comparable stores yet"}
                            </h3>
                            <p>
                              {localStores.length
                                ? `Found ${localStores.length} mapped locations near the shared coordinates. Package pricing is unavailable. `
                                : "Share your location to compare specific nearby locations. "}
                              Open each retailer to confirm current local price,
                              package size, sale, and availability.
                            </p>
                          </div>
                          <a
                            className="nearby-store-link"
                            href={mapSearchUrl}
                            target="_blank"
                            rel="noreferrer"
                          >
                            View nearby stores ↗
                          </a>
                        </div>
                        <div className="store-cards">
                          {storeEstimates.map((store, index) => (
                            <article
                              className=""
                              key={`${store.name}-${"distance" in store ? store.distance : index}`}
                            >
                              <div className="store-card-title">
                                <h4>{store.name}</h4>
                                <b>Check local price</b>
                              </div>
                              {typeof store.distance === "number" && (
                                <small className="local-store-distance">
                                  {store.distance} miles straight-line distance
                                  {"address" in store && store.address
                                    ? ` · ${store.address}`
                                    : ""}
                                </small>
                              )}
                              <p>{store.note}</p>
                              <small>
                                {groceryItems.length} ingredient lines · package prices not available
                              </small>
                              <div>
                                <a
                                  href={store.shop}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  Shop {store.name} ↗
                                </a>
                                <a
                                  href={store.mapUrl || store.url}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  {typeof store.distance === "number" ? "Open this mapped location" : "Find store locations"}
                                </a>
                              </div>
                            </article>
                          ))}
                        </div>
                        <details className="price-breakdown">
                          <summary>See estimated prices for every item</summary>
                          <div>
                            {groceryItems.map((item) => (
                              <p key={item}>
                                <span>{item}</span>
                                <b>{planningLine(item)?.low==null?"Needs quantity":`$${planningLine(item)!.low!.toFixed(2)}–$${planningLine(item)!.high!.toFixed(2)}`}</b>
                              </p>
                            ))}
                          </div>
                        </details>
                      </div>
                    </>
                  )}
                  <div className="fulfillment-estimate">
                    <h4>Grocery bill planning range</h4>
                    <p>
                      <span>Estimated products</span>
                      <b>{estimatedTotal===null?planningBillLabel:priceLabel(estimatedTotal)}</b>
                    </p>
                    <p><span>Estimate coverage</span><b>{planningBill.coverage.priced} of {planningBill.coverage.total} ingredient lines</b></p>
                    <p>
                      <span>Estimated product markup</span>
                      <b>Not available</b>
                    </p>
                    <p>
                      <span>Pickup fee</span>
                      <b>Confirm with retailer</b>
                    </p>
                    <p>
                      <span>Delivery fee</span>
                      <b>Confirm with retailer</b>
                    </p>
                    <p>
                      <span>Service / small-order fee</span>
                      <b>Confirm with retailer</b>
                    </p>
                    <p>
                      <span>Estimated tip and tax</span>
                      <b>Calculated at checkout</b>
                    </p>
                    <p>
                      <span>Membership price / savings</span>
                      <b>Not available from current data source</b>
                    </p>
                  </div>
                  <p className="pricing-disclosure">
                    <b>
                      Planning estimate—not a retailer quote:
                    </b>{" "}
                    The range uses required quantities and typical U.S. package ranges. Flow does not claim a nearby store is cheapest without compatible live basket prices. Retailer
                    checkout is the final price. Flow separately labels fees it
                    cannot obtain instead of hiding them.
                  </p>
                </div>
              )}
            </section>
          )}
          <div className="meal-foot">
            <div>
              <span>✦</span>
              <p>
                <b>Flexible by design</b>
                <small>
                  Portions and energy needs are individual. Use hunger,
                  fullness, training demands, and professional guidance rather
                  than treating this as a prescription.
                </small>
              </p>
            </div>
            <button onClick={() => setMode("setup")}>Adjust my foods</button>
          </div>
        </>
      )}
    </div>
  );
}

function Wearables({
  data,
  setData,
}: {
  data: Saved;
  setData: (data: Saved) => void;
}) {
  const [message, setMessage] = useState(
    "Connect a compatible watch or fitness tracker to keep your movement data together.",
  );
  const [pairing, setPairing] = useState(false);
  const connections = data.wearables || [];
  const pairBluetooth = async () => {
    const bluetooth = (
      navigator as Navigator & {
        bluetooth?: {
          requestDevice: (options: {
            acceptAllDevices: boolean;
            optionalServices: string[];
          }) => Promise<{
            id: string;
            name?: string | null;
            gatt?: { connect: () => Promise<unknown> };
          }>;
        };
      }
    ).bluetooth;
    if (!bluetooth) {
      setMessage(
        "Bluetooth pairing is not available in this browser. On Android, open FlowHF in Chrome. Apple Watch health data requires the FlowHF iPhone app integration.",
      );
      return;
    }
    setPairing(true);
    try {
      const device = await bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: [
          "heart_rate",
          "battery_service",
          "device_information",
        ],
      });
      if (device.gatt) await device.gatt.connect();
      const connected: WearableConnection = {
        id: device.id,
        name: device.name || "Bluetooth wearable",
        provider: "Bluetooth",
        connectedAt: new Date().toISOString(),
        status: "paired",
      };
      setData({
        ...data,
        wearables: [
          ...connections.filter((item) => item.id !== connected.id),
          connected,
        ],
      });
      setMessage(`${connected.name} is paired with this FlowHF profile.`);
    } catch (error) {
      if ((error as Error).name !== "NotFoundError")
        setMessage(
          "FlowHF could not pair that device. Make sure Bluetooth is on and the watch is discoverable.",
        );
    } finally {
      setPairing(false);
    }
  };
  const remove = (id: string) =>
    setData({
      ...data,
      wearables: connections.filter((item) => item.id !== id),
    });
  return (
    <section className="wearables-card">
      <div className="wearables-head">
        <div>
          <span>SMART WATCHES &amp; TRACKERS</span>
          <h3>Connect your wearable</h3>
          <p>{message}</p>
        </div>
        <button className="primary" disabled={pairing} onClick={pairBluetooth}>
          {pairing ? "Pairing…" : "＋ Pair Bluetooth device"}
        </button>
      </div>
      <div className="wearable-providers">
        {[
          "Apple Watch / Health",
          "Fitbit",
          "Garmin",
          "Samsung Health",
          "Google Health Connect",
        ].map((provider) => (
          <button key={provider} disabled aria-disabled="true">
            <b>{provider}</b>
            <small>Coming soon · administrator setup required</small>
          </button>
        ))}
      </div>
      {connections.filter((item) => item.status === "paired").length > 0 && (
        <div className="connected-wearables">
          {connections
            .filter((item) => item.status === "paired")
            .map((item) => (
              <article key={item.id}>
                <span>✓</span>
                <div>
                  <b>{item.name}</b>
                  <small>
                    Paired on this device ·{" "}
                    {new Date(item.connectedAt).toLocaleString()}
                  </small>
                </div>
                <button
                  onClick={() => remove(item.id)}
                  aria-label={`Disconnect ${item.name}`}
                >
                  Disconnect
                </button>
              </article>
            ))}
        </div>
      )}
      <p className="wearable-privacy">
        Wearable data belongs only to this signed-in account. FlowHF never
        shares it with another profile.
      </p>
    </section>
  );
}

function Profile({
  data,
  setData,
  clearData,
  authUser,
  onAuthenticated,
  onSignOut,
}: {
  data: Saved;
  setData: (d: Saved) => void;
  clearData: () => void;
  authUser: User | null;
  onAuthenticated: (user: User, isNew: boolean) => void;
  onSignOut: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(data.name || "");
  const [sex, setSex] = useState<Saved["sex"]>(data.sex);
  const [accountOpen, setAccountOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetText, setResetText] = useState("");
  const [billingMessage, setBillingMessage] = useState("");
  const [cancelOpen,setCancelOpen]=useState(false);
  const [cancelReason,setCancelReason]=useState('');
  const portalMounted=useRef(true),portalPending=useRef(false);
  useEffect(()=>{portalMounted.current=true;return()=>{portalMounted.current=false;};},[]);
  const nameValid = name.trim().length >= 1 && name.trim().length <= 80;
  const openBilling = async () => {
    if(portalPending.current || !portalMounted.current) return;
    portalPending.current=true;
    setBillingMessage("Opening secure billing…");
    try {
      const response = await premiumFetch("/api/billing/portal", {
        method: "POST",
        headers: {'x-flowhf-expected-user':authUser?.id || data.profileId || ''},
      });
      const result = (await response.json()) as {
        url?: string;
        error?: string;
      };
      if(!portalMounted.current) return;
      if (!response.ok || !result.url)
        throw new Error(result.error || "Billing could not be opened.");
      location.assign(result.url);
    } catch (error) {
      if(!portalMounted.current) return;
      setBillingMessage(
        error instanceof Error ? error.message : "Billing could not be opened.",
      );
    } finally {portalPending.current=false;}
  };
  const save = () => {
    if (!nameValid) return;
    const updated = { ...data, name: name.trim(), sex };
    setData({
      ...updated,
      plan:
        data.onboarded &&
        workoutSelectionKey(updated) !== workoutSelectionKey(data)
          ? generateVisualPlan(updated)
          : data.plan,
    });
    setEditing(false);
  };
  return (
    <div className="page profile-page">
      <Header
        eyebrow="YOUR SPACE"
        title="Profile & preferences"
        sub="You’re always in control of how Flow adapts."
      />
      <section className="profile-card">
        <span className="avatar large">
          {(data.name || "You")
            .split(" ")
            .map((x) => x[0])
            .join("")
            .slice(0, 2)
            .toUpperCase()}
        </span>
        <div>
          <h2>{data.name || "Your profile"}</h2>
          <p>Flow member · {data.completed} workouts completed</p>
        </div>
        <button onClick={() => setEditing(true)}>Edit profile</button>
      </section>
      <section className="account-card">
        <div>
          <span className="eyebrow">YOUR DATA</span>
          <h3>{authUser ? "Account details" : "Use Flow your way"}</h3>
          <p>
            {authUser
              ? `Signed in as ${authUser.email}. Your plans and progress sync privately across your devices.`
              : "No account is required. Your plan, meals, check-ins, and progress are remembered privately on this device."}
          </p>
        </div>
        <button
          className="secondary"
          onClick={() => setAccountOpen((value) => !value)}
        >
          {authUser ? "Manage account" : "Create account or sign in"}
        </button>
      </section>
      {accountOpen && (
        <section className="profile-editor account-editor">
          {authUser ? (
            <>
              <h3>Secure FlowHF account</h3>
              <p>
                Your verified account is <b>{authUser.email}</b>. Data from
                other guests or accounts is never loaded into this account.
              </p>
              <div>
                <button
                  className="secondary"
                  onClick={() => setAccountOpen(false)}
                >
                  Close
                </button>
                <button className="danger-soft" onClick={onSignOut}>
                  Sign out
                </button>
              </div>
            </>
          ) : (
            <AuthPanel onAuthenticated={onAuthenticated} />
          )}
        </section>
      )}
      {editing && (
        <section className="profile-editor">
          <h3>Edit profile</h3>
          <label>
            Display name
            <input
              autoFocus
              maxLength={80}
              aria-invalid={!nameValid}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Your name"
            />
            {!nameValid && (
              <small className="field-error">
                Enter a display name between 1 and 80 characters.
              </small>
            )}
          </label>
          <label>
            Which should Flow consider for your training?
            <select
              value={sex || ""}
              onChange={(e) => setSex(e.target.value as Saved["sex"])}
            >
              <option value="" disabled>
                Choose one
              </option>
              <option>Woman</option>
              <option>Man</option>
              <option>Prefer not to say</option>
            </select>
          </label>
          <div>
            <button className="secondary" onClick={() => setEditing(false)}>
              Cancel
            </button>
            <button className="primary" disabled={!nameValid} onClick={save}>
              Save changes
            </button>
          </div>
        </section>
      )}
      <Wearables data={data} setData={setData} />
      <section className="settings">
        <h3>Membership &amp; billing</h3>
        <div className="billing-settings">
          <span>
            FlowHF membership
            <small>
              {data.subscriptionAccess === "qa"
                ? "QA access · server verified"
                : data.subscriptionStatus === "active"
                  ? data.subscriptionCancelAtPeriodEnd &&
                    (data.subscriptionCancelAt || data.subscriptionCurrentPeriodEnd) &&
                    Number.isFinite(Date.parse(data.subscriptionCancelAt || data.subscriptionCurrentPeriodEnd!))
                    ? `Flow+ active until ${new Date(data.subscriptionCancelAt || data.subscriptionCurrentPeriodEnd!).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })} · cancellation scheduled`
                    : "Flow+ active · $11.11 per month"
                  : "Free Flow · upgrade whenever you are ready"}
            </small>
          </span>
          {data.subscriptionStatus === "active" &&
            data.subscriptionAccess !== "qa" && (
              <div className="billing-actions">
                <button className="secondary" onClick={openBilling}>Manage billing &amp; invoices</button>
                <button className="danger-soft" onClick={()=>setCancelOpen(true)}>I’m considering canceling</button>
              </div>
            )}
        </div>
        {cancelOpen&&<form className="progress-record-form cancellation-reason" onSubmit={event=>{event.preventDefault();if(!cancelReason)return;void trackProductEvent('cancellation_started',{reason:cancelReason});setCancelOpen(false);void openBilling();}}>
          <h4>Before secure cancellation</h4>
          <p>Your answer helps improve FlowHF. It does not cancel your membership; cancellation is completed securely in Stripe.</p>
          <label htmlFor="cancel-reason">What is the main reason you’re considering canceling?</label>
          <select id="cancel-reason" required value={cancelReason} onChange={event=>setCancelReason(event.target.value)}>
            <option value="">Choose a reason</option><option value="cost">Cost</option><option value="not_using">Not using it enough</option><option value="missing_feature">Missing something I need</option><option value="hard_to_use">Hard to use</option><option value="results">Not seeing the results I expected</option><option value="temporary">Taking a temporary break</option><option value="other">Another reason</option>
          </select>
          <div><button type="button" className="secondary" onClick={()=>setCancelOpen(false)}>Keep my membership</button><button type="submit" disabled={!cancelReason}>Continue to secure billing</button></div>
        </form>}
        {billingMessage && (
          <p className="billing-message" role="status">
            {billingMessage}
          </p>
        )}
        <h3>Workout preferences</h3>
        <div>
          <span>Preferred environments</span>
          <b>{data.environments.join(", ") || "Not chosen"}</b>
        </div>
        <div>
          <span>Experience</span>
          <b>{data.experience}</b>
        </div>
        <div>
          <span>Activity level</span>
          <b>{data.activity}</b>
        </div>
        <div>
          <span>Training profile</span>
          <b>{data.sex || "Not chosen"}</b>
        </div>
        <div>
          <span>Weekly goal</span>
          <b>{data.days} workouts</b>
        </div>
        <h3>Meal preferences</h3>
        <div>
          <span>Meal plan</span>
          <b>
            {data.mealPrefs
              ? `${data.mealPrefs.style} · ${data.mealPrefs.likes.length} likes saved`
              : "Not set up yet"}
          </b>
        </div>
        <h3>Accessibility & sound</h3>
        <label>
          <span>
            Voice announcements<small>Exercise, set and timer cues</small>
          </span>
          <input
            type="checkbox"
            checked={!!data.voiceAnnouncements}
            onChange={(e) =>
              setData({ ...data, voiceAnnouncements: e.target.checked })
            }
          />
        </label>
        <label>
          <span>
            Automatic rest progression<small>Move on when the timer ends</small>
          </span>
          <input
            type="checkbox"
            checked={!!data.autoRestProgression}
            onChange={(e) =>
              setData({ ...data, autoRestProgression: e.target.checked })
            }
          />
        </label>
        <details className="data-controls">
          <summary>Data &amp; privacy controls</summary>
          <p>
            {authUser
              ? "Your plans and history are encrypted in transit and synced to your FlowHF account. This device also keeps a local cache and temporary media previews."
              : "This unsigned local session is stored only on this device."}{" "}
            One user’s answers and plans are never used for another user.
          </p>
          {!resetOpen ? (
            <button className="reset" onClick={() => setResetOpen(true)}>
              Clear data from this device
            </button>
          ) : (
            <div className="reset-confirm">
              <b>
                {DEVICE_CLEAR_DESCRIPTION} Server-synced information,
                subscriptions, invoices and the account remain unchanged.
              </b>
              <label>
                Type CLEAR to confirm
                <input
                  value={resetText}
                  onChange={(e) => setResetText(e.target.value)}
                />
              </label>
              <div>
                <button
                  className="secondary"
                  onClick={() => {
                    setResetOpen(false);
                    setResetText("");
                  }}
                >
                  Cancel
                </button>
                <button
                  className="reset"
                  disabled={resetText !== "CLEAR"}
                  onClick={clearData}
                >
                  Clear this device only
                </button>
              </div>
            </div>
          )}
        </details>
      </section>
    </div>
  );
}
