"use client";

import { useEffect, useMemo, useState } from "react";
import { DateTime, Duration } from "luxon";
import {
  Clock3,
  Compass,
  Loader2,
  MapPin,
  RefreshCcw,
  Search,
} from "lucide-react";

type PrayerKey =
  | "Fajr"
  | "Sunrise"
  | "Dhuhr"
  | "Asr"
  | "Maghrib"
  | "Isha";

type PrayerResponse = {
  data: {
    timings: Record<string, string>;
    date: {
      readable: string;
      timestamp: string;
      hijri: {
        day: string;
        month: { ar: string };
        year: string;
        weekday: { ar: string };
      };
      gregorian: {
        date: string;
        month: { ar: string };
        year: string;
        weekday: { ar: string };
      };
    };
    meta: {
      timezone: string;
      method: {
        name: string;
      };
      latitude: number;
      longitude: number;
    };
  };
};

type LocationInfo = {
  name: string;
  country?: string;
  latitude: number;
  longitude: number;
  timezone: string;
};

type Suggestion = {
  id: string;
  name: string;
  admin?: string;
  country?: string;
  latitude: number;
  longitude: number;
  timezone: string;
};

type GeocodingResult = {
  id: number | string;
  name: string;
  admin1?: string;
  admin2?: string;
  country?: string;
  latitude: number;
  longitude: number;
  timezone: string;
};

const prayerOrder: PrayerKey[] = [
  "Fajr",
  "Sunrise",
  "Dhuhr",
  "Asr",
  "Maghrib",
  "Isha",
];

const labels: Record<PrayerKey, string> = {
  Fajr: "الفجر",
  Sunrise: "الشروق",
  Dhuhr: "الظهر",
  Asr: "العصر",
  Maghrib: "المغرب",
  Isha: "العشاء",
};

const formatCountdown = (diff: Duration) => {
  const shifted = diff.shiftTo("hours", "minutes", "seconds");
  const hours = Math.max(0, Math.floor(shifted.hours));
  const minutes = Math.max(0, Math.floor(shifted.minutes % 60));
  const seconds = Math.max(0, Math.floor(shifted.seconds % 60));
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(
    2,
    "0"
  )}:${String(seconds).padStart(2, "0")}`;
};

const sanitizePrayerTime = (time: string) => time.split(" ")[0] ?? time;

export default function Home() {
  const [location, setLocation] = useState<LocationInfo | null>(null);
  const [prayerTimes, setPrayerTimes] = useState<Record<string, string> | null>(
    null
  );
  const [hijriDate, setHijriDate] = useState<string>("");
  const [gregorianDate, setGregorianDate] = useState<string>("");
  const [calculationMethod, setCalculationMethod] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);
  const [initializing, setInitializing] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState<string>("");
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [searchLoading, setSearchLoading] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<DateTime>(DateTime.now());

  useEffect(() => {
    const interval = setInterval(() => {
      setCurrentTime(DateTime.now());
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  const fetchPrayerTimes = async (
    coords: {
      latitude: number;
      longitude: number;
      name: string;
      country?: string;
    },
    tzHint?: string
  ) => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        latitude: coords.latitude.toString(),
        longitude: coords.longitude.toString(),
        method: "4", // Umm Al-Qura University, Makkah
        school: "0",
        tune: "0,0,0,0,0,0,0,0,0",
      });

      if (tzHint) {
        params.append("timezonestring", tzHint);
      }

      const response = await fetch(
        `https://api.aladhan.com/v1/timings?${params.toString()}`
      );

      if (!response.ok) {
        throw new Error("تعذَّر تحميل مواقيت الصلاة");
      }

      const json = (await response.json()) as PrayerResponse;

      if (!json?.data) {
        throw new Error("بيانات غير متوقّعة من الخادم");
      }

      const timezone = json.data.meta.timezone;
      const readableHijri = `${json.data.date.hijri.weekday.ar}، ${json.data.date.hijri.day} ${json.data.date.hijri.month.ar} ${json.data.date.hijri.year} هـ`;
      const readableGregorian = `${json.data.date.gregorian.weekday.ar}، ${json.data.date.gregorian.date} م`;

      setPrayerTimes(json.data.timings);
      setHijriDate(readableHijri);
      setGregorianDate(readableGregorian);
      setCalculationMethod(json.data.meta.method.name);
      setLocation({
        name: coords.name,
        country: coords.country,
        latitude: json.data.meta.latitude,
        longitude: json.data.meta.longitude,
        timezone,
      });
    } catch (err) {
      console.error(err);
      setError(
        err instanceof Error ? err.message : "حدث خطأ غير متوقّع. حاول مجددًا"
      );
    } finally {
      setLoading(false);
      setInitializing(false);
    }
  };

  const reverseGeocode = async (lat: number, lon: number) => {
    try {
      const res = await fetch(
        `https://geocoding-api.open-meteo.com/v1/reverse?latitude=${lat}&longitude=${lon}&language=ar&format=json`
      );
      if (!res.ok) {
        return null;
      }
      const data = await res.json();
      const result = data?.results?.[0];
      if (!result) {
        return null;
      }
      const pieces = [result.name, result.admin1].filter(Boolean).join("، ");
      return {
        name: pieces || "الموقع الحالي",
        country: result.country,
      };
    } catch (err) {
      console.warn("reverse geocode failed", err);
      return null;
    }
  };

  useEffect(() => {
    const detectLocation = async () => {
      try {
        if (typeof window === "undefined" || !navigator.geolocation) {
          throw new Error();
        }

        const position = await new Promise<GeolocationPosition>((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(resolve, reject, {
            enableHighAccuracy: false,
            timeout: 8000,
          });
        });

        const { latitude, longitude } = position.coords;
        const geo = await reverseGeocode(latitude, longitude);

        await fetchPrayerTimes(
          {
            latitude,
            longitude,
            name: geo?.name ?? "الموقع الحالي",
            country: geo?.country,
          },
          undefined
        );
        return;
      } catch (err) {
        console.warn("geolocation error", err);
      }

      try {
        const fallback = await fetch("https://ipapi.co/json");
        if (!fallback.ok) {
          throw new Error();
        }
        const json = await fallback.json();
        await fetchPrayerTimes(
          {
            latitude: json.latitude,
            longitude: json.longitude,
            name: `${json.city ?? "موقع غير معروف"}${
              json.region ? "، " + json.region : ""
            }`,
            country: json.country_name,
          },
          json.timezone
        );
      } catch (err) {
        console.warn("ip lookup failed", err);
        setInitializing(false);
        setError(
          "لم نتمكن من تحديد موقعك تلقائيًا. ابحث عن مدينتك في الأعلى."
        );
      }
    };

    detectLocation();
  }, []);

  useEffect(() => {
    if (!searchTerm.trim()) {
      setSuggestions([]);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setSearchLoading(true);
      try {
        const url = new URL("https://geocoding-api.open-meteo.com/v1/search");
        url.searchParams.set("name", searchTerm);
        url.searchParams.set("count", "7");
        url.searchParams.set("language", "ar");
        url.searchParams.set("format", "json");

        const res = await fetch(url, { signal: controller.signal });
        if (!res.ok) {
          throw new Error();
        }
        const data: { results?: GeocodingResult[] } = await res.json();
        const mapped: Suggestion[] = (data?.results ?? []).map((item) => ({
          id: `${item.id}`,
          name: item.name,
          admin: item.admin1 ?? item.admin2 ?? undefined,
          country: item.country,
          latitude: item.latitude,
          longitude: item.longitude,
          timezone: item.timezone,
        }));
        setSuggestions(mapped);
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          console.warn("search error", err);
        }
      } finally {
        setSearchLoading(false);
      }
    }, 450);

    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [searchTerm]);

  const nextPrayer = useMemo(() => {
    if (!prayerTimes || !location) {
      return null;
    }

    const now = currentTime.setZone(location.timezone).setLocale("ar");
    for (const key of prayerOrder) {
      const raw = prayerTimes[key];
      if (!raw) continue;
      const [hour, minute] = sanitizePrayerTime(raw)
        .split(":")
        .map((value) => parseInt(value, 10));
      if (Number.isNaN(hour) || Number.isNaN(minute)) {
        continue;
      }

      let date = DateTime.fromObject(
        {
          year: now.year,
          month: now.month,
          day: now.day,
          hour,
          minute,
        },
        { zone: location.timezone, locale: "ar" }
      );

      if (date <= now.plus({ seconds: 30 })) {
        date = date.plus({ days: 1 });
      }

      if (date > now) {
          return {
            key,
            label: labels[key],
            time: date,
            diff: date.diff(now),
          };
      }
    }

    const fallbackKey = prayerOrder[0];
    const raw = prayerTimes[fallbackKey];
    if (!raw) return null;
    const [hour, minute] = sanitizePrayerTime(raw)
      .split(":")
      .map((value) => parseInt(value, 10));
    const date = DateTime.fromObject(
      {
        year: currentTime.year,
        month: currentTime.month,
        day: currentTime.day,
        hour,
        minute,
      },
      { zone: location.timezone, locale: "ar" }
    ).plus({ days: 1 });
    return {
      key: fallbackKey,
      label: labels[fallbackKey],
      time: date,
      diff: date.diff(currentTime.setZone(location.timezone)),
    };
  }, [currentTime, location, prayerTimes]);

  const handleSuggestionClick = async (suggestion: Suggestion) => {
    setSearchTerm("");
    setSuggestions([]);
    await fetchPrayerTimes(
      {
        latitude: suggestion.latitude,
        longitude: suggestion.longitude,
        name: `${suggestion.name}${
          suggestion.admin ? "، " + suggestion.admin : ""
        }`,
        country: suggestion.country,
      },
      suggestion.timezone
    );
  };

  const handleRefresh = async () => {
    if (!location) {
      return;
    }
    await fetchPrayerTimes(
      {
        latitude: location.latitude,
        longitude: location.longitude,
        name: location.name,
        country: location.country,
      },
      location.timezone
    );
  };

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-5xl flex-col gap-8 p-6 md:p-10">
      <header className="flex flex-col gap-2">
        <span className="text-sm text-slate-400">بسم الله الرحمن الرحيم</span>
        <h1 className="text-3xl font-semibold text-white md:text-4xl">
          مواقيت الصلاة
        </h1>
        <p className="max-w-2xl text-base text-slate-300">
          تابع أوقات الصلوات الخمس بدقة، مع إمكانية تحديد موقعك تلقائيًا أو البحث عن
          أي مدينة حول العالم.
        </p>
      </header>

      <section className="grid gap-6 lg:grid-cols-[1.6fr,1fr]">
        <div className="flex flex-col gap-6">
          <div className="rounded-3xl border border-slate-800 bg-slate-900/70 p-6 shadow-2xl shadow-sky-500/10 backdrop-blur">
            <div className="flex flex-col gap-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3 text-right">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-500/20 text-sky-300">
                    <Compass className="h-6 w-6" />
                  </div>
                  <div>
                    <p className="text-sm text-slate-400">الموقع الحالي</p>
                    <h2 className="text-xl font-semibold text-white">
                      {location ? (
                        <span>
                          {location.name}
                          {location.country ? `، ${location.country}` : ""}
                        </span>
                      ) : initializing ? (
                        "جارٍ تحديد الموقع..."
                      ) : (
                        "لم يتم تحديد موقع"
                      )}
                    </h2>
                  </div>
                </div>

                <button
                  onClick={handleRefresh}
                  className="flex items-center justify-center gap-2 rounded-full border border-slate-700 px-4 py-2 text-sm font-medium text-slate-200 transition hover:border-sky-500 hover:text-white"
                  disabled={loading || initializing || !location}
                >
                  {loading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <RefreshCcw className="h-4 w-4" />
                  )}
                  تحديث المواقيت
                </button>
              </div>

              {error && (
                <div className="rounded-2xl border border-rose-400/40 bg-rose-500/10 p-4 text-sm text-rose-100">
                  {error}
                </div>
              )}

              <div className="grid gap-4 rounded-2xl border border-slate-800 bg-slate-950/60 p-4 sm:grid-cols-2">
                <div className="space-y-2 text-sm text-slate-300">
                  <p className="text-slate-400">التاريخ الهجري</p>
                  <p className="text-lg font-medium text-white">
                    {hijriDate || "—"}
                  </p>
                </div>
                <div className="space-y-2 text-sm text-slate-300">
                  <p className="text-slate-400">التاريخ الميلادي</p>
                  <p className="text-lg font-medium text-white">
                    {gregorianDate || "—"}
                  </p>
                </div>
              </div>

              <div className="rounded-2xl border border-sky-500/40 bg-sky-500/10 p-5 text-white">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-3">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/10">
                      <Clock3 className="h-6 w-6" />
                    </div>
                    <div>
                      <p className="text-sm text-slate-200/80">الصلاة القادمة</p>
                      <h3 className="text-2xl font-semibold">
                        {nextPrayer ? nextPrayer.label : "—"}
                      </h3>
                    </div>
                  </div>
                  <div className="text-left">
                    <p className="text-sm text-slate-100/70">الوقت المتبقي</p>
                    <p className="text-2xl font-mono">
                      {nextPrayer ? formatCountdown(nextPrayer.diff) : "00:00:00"}
                    </p>
                  </div>
                </div>
                {nextPrayer && (
                  <p className="pt-3 text-sm text-slate-200/80">
                    عند الساعة {nextPrayer.time.setLocale("ar").toFormat("hh:mm a")}
                  </p>
                )}
              </div>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {prayerOrder.map((key) => {
                  const value = prayerTimes ? prayerTimes[key] : null;
                  const isNext = nextPrayer?.key === key;
                  return (
                    <div
                      key={key}
                      className={`relative overflow-hidden rounded-2xl border p-4 transition ${
                        isNext
                          ? "border-sky-500/80 bg-sky-500/15 shadow-lg shadow-sky-500/30"
                          : "border-slate-800 bg-slate-900/40"
                      }`}
                    >
                      {isNext && (
                        <span className="absolute inset-x-0 top-0 h-1 bg-gradient-to-l from-sky-400 via-cyan-400 to-sky-500" />
                      )}
                      <div className="flex items-center justify-between">
                        <p className="text-sm text-slate-300">{labels[key]}</p>
                        {isNext && (
                          <span className="rounded-full bg-sky-500/20 px-3 py-1 text-xs text-sky-100">
                            القادمة
                          </span>
                        )}
                      </div>
                      <p className="pt-3 text-2xl font-semibold text-white">
                        {value ? sanitizePrayerTime(value) : "—"}
                      </p>
                    </div>
                  );
                })}
              </div>

              {calculationMethod && (
                <p className="text-sm text-slate-500">
                  طريقة الحساب: {calculationMethod}
                </p>
              )}
            </div>
          </div>
        </div>

        <aside className="flex flex-col gap-6">
          <div className="rounded-3xl border border-slate-800 bg-slate-900/70 p-6 shadow-2xl shadow-cyan-500/10 backdrop-blur">
            <div className="mb-4 flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-cyan-500/15 text-cyan-300">
                <MapPin className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-lg font-semibold text-white">ابحث عن مدينة</h3>
                <p className="text-sm text-slate-400">
                  أدخل اسم المدينة بالعربية أو بالإنجليزية.
                </p>
              </div>
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-500" />
              <input
                type="search"
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
                placeholder="مثال: الرياض، القاهرة، London"
                className="w-full rounded-2xl border border-slate-700 bg-slate-950/70 py-3 pr-4 pl-12 text-sm text-white outline-none transition focus:border-cyan-400 focus:ring-2 focus:ring-cyan-500/40"
                dir="rtl"
              />
            </div>

            {searchLoading && (
              <div className="flex items-center gap-2 pt-3 text-sm text-slate-400">
                <Loader2 className="h-4 w-4 animate-spin" />
                جاري البحث...
              </div>
            )}

            {suggestions.length > 0 && (
              <ul className="mt-4 space-y-2">
                {suggestions.map((suggestion) => (
                  <li key={suggestion.id}>
                    <button
                      onClick={() => handleSuggestionClick(suggestion)}
                      className="w-full rounded-2xl border border-transparent bg-slate-950/60 px-4 py-3 text-right text-sm text-slate-200 transition hover:border-cyan-500/60 hover:text-white"
                    >
                      <p className="font-medium">
                        {suggestion.name}
                        {suggestion.admin ? `، ${suggestion.admin}` : ""}
                      </p>
                      <p className="text-xs text-slate-400">
                        {suggestion.country ?? "—"}
                      </p>
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {!searchLoading && searchTerm && suggestions.length === 0 && (
              <p className="pt-3 text-sm text-slate-400">
                لم يتم العثور على نتائج. حاول كتابة الاسم بشكل مختلف.
              </p>
            )}
          </div>

          <div className="rounded-3xl border border-slate-800 bg-slate-900/70 p-6 text-sm leading-7 text-slate-300">
            <h3 className="mb-3 text-base font-semibold text-white">
              نصائح للاستفادة القصوى
            </h3>
            <ul className="space-y-2">
              <li>• حدّث المواقيت عند السفر بين المدن.</li>
              <li>• فعّل تحديد الموقع من المتصفح للحصول على أوقات أدق.</li>
              <li>• اعتمد على العدّ التنازلي للاستعداد قبل الصلاة القادمة.</li>
            </ul>
          </div>
        </aside>
      </section>

      <footer className="border-t border-slate-800/60 pt-4 text-xs text-slate-500">
        آخر تحديث: {(location
          ? currentTime.setZone(location.timezone)
          : currentTime
        )
          .setLocale("ar")
          .toFormat("dd LLLL yyyy، hh:mm a")}
      </footer>
    </main>
  );
}
