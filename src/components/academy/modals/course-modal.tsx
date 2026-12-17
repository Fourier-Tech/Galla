"use client";

import React, { useEffect, useMemo, useState } from "react";
import { X, Loader2, BookOpen, AlertCircle } from "lucide-react";
import { useUiLayer } from "@/lib/ui/layer-stack";
import { saveAcademyCourseAction } from "@/app/academy/actions";
import type { AcademyCourseRow, AcademyTutorRow } from "@/types/academy";

interface Props {
  isOpen: boolean;
  courseToEdit: AcademyCourseRow | null;
  existingCourses: AcademyCourseRow[];
  tutors: AcademyTutorRow[];
  onClose: () => void;
  onSaved: () => void;
}

const STARTER_CATEGORIES = ["Makeup", "Hair", "Skin & Aesthetics", "Mehendi", "Nails", "Complete Parlour"];

export function CourseModal({
  isOpen,
  courseToEdit,
  existingCourses,
  tutors,
  onClose,
  onSaved,
}: Props) {
  const categories = useMemo(() => {
    const s = new Set(STARTER_CATEGORIES);
    existingCourses.forEach((c) => {
      if (c.category?.trim()) s.add(c.category.trim());
    });
    return Array.from(s).sort();
  }, [existingCourses]);

  const [name, setName] = useState("");
  const [category, setCategory] = useState("Makeup");
  const [customCat, setCustomCat] = useState("");
  const [durationValue, setDurationValue] = useState("1");
  const [durationUnit, setDurationUnit] = useState<"days" | "weeks" | "months">("months");
  const [totalSessions, setTotalSessions] = useState("");
  const [courseFee, setCourseFee] = useState("");
  const [defaultTutorId, setDefaultTutorId] = useState("");
  const [description, setDescription] = useState("");
  const [syllabus, setSyllabus] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useUiLayer(isOpen, onClose, { disabled: loading });

  useEffect(() => {
    if (!isOpen) return;
    if (courseToEdit) {
      setName(courseToEdit.name);
      if (categories.includes(courseToEdit.category)) {
        setCategory(courseToEdit.category);
        setCustomCat("");
      } else {
        setCategory("custom");
        setCustomCat(courseToEdit.category);
      }
      setDurationValue(String(courseToEdit.durationValue));
      setDurationUnit(courseToEdit.durationUnit);
      setTotalSessions(courseToEdit.totalSessions ? String(courseToEdit.totalSessions) : "");
      setCourseFee(String(courseToEdit.courseFee));
      setDefaultTutorId(courseToEdit.defaultTutorId || "");
      setDescription(courseToEdit.description || "");
      setSyllabus(courseToEdit.syllabus || "");
    } else {
      setName("");
      setCategory(categories[0] || "Makeup");
      setCustomCat("");
      setDurationValue("1");
      setDurationUnit("months");
      setTotalSessions("");
      setCourseFee("");
      setDefaultTutorId(tutors[0]?.id || "");
      setDescription("");
      setSyllabus("");
    }
    setError(null);
  }, [isOpen, courseToEdit, categories, tutors]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedCategory = category === "custom" ? customCat.trim() : category;
    if (!resolvedCategory) {
      setError("Please specify a course category.");
      return;
    }

    setLoading(true);
    setError(null);
    const res = await saveAcademyCourseAction({
      id: courseToEdit?.id,
      name: name.trim(),
      category: resolvedCategory,
      description: description.trim(),
      durationValue: Math.max(1, parseInt(durationValue, 10) || 1),
      durationUnit,
      totalSessions: totalSessions ? Math.max(1, parseInt(totalSessions, 10) || 1) : null,
      courseFee: Math.max(0, Number(courseFee) || 0),
      defaultTutorId: defaultTutorId || null,
      syllabus: syllabus.trim(),
    });
    setLoading(false);
    if (res.success) {
      onSaved();
      onClose();
    } else {
      setError(res.error || "Unable to save course.");
    }
  };

  return (
    <div
      onClick={() => !loading && onClose()}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[90dvh] flex flex-col rounded-[8px] border border-galla-line bg-galla-surface shadow-xl overflow-hidden"
      >
        <div className="flex items-center justify-between border-b border-galla-line px-5 py-4 bg-galla-paper/30">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-[5px] bg-galla-teal-soft text-galla-teal">
              <BookOpen className="h-4 w-4" />
            </div>
            <h3 className="text-[15px] font-bold text-galla-ink font-heading">
              {courseToEdit ? "Edit Course" : "Create Academy Course"}
            </h3>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={onClose}
            className="h-8 w-8 rounded-[5px] border border-galla-line flex items-center justify-center text-galla-ink hover:bg-galla-paper cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto">
          {error && (
            <div className="flex items-center gap-2 p-2.5 rounded-[5px] bg-red-50 border border-red-200 text-[12.5px] text-red-700">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1">
              Course Name <span className="text-red-500">*</span>
            </label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Pro Bridal Makeup & Hairstyling"
              className="w-full rounded-[5px] border border-galla-line bg-galla-paper px-3 py-2 text-[13.5px] text-galla-ink focus:border-galla-teal focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1">
                Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-[5px] border border-galla-line bg-galla-paper px-3 py-2 text-[13px] text-galla-ink"
              >
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
                <option value="custom">+ Custom category...</option>
              </select>
              {category === "custom" && (
                <input
                  required
                  value={customCat}
                  onChange={(e) => setCustomCat(e.target.value)}
                  placeholder="Enter new category"
                  className="mt-1.5 w-full rounded-[5px] border border-galla-line bg-white px-3 py-1.5 text-[12.5px]"
                />
              )}
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1">
                Standard Course Fee (₹) <span className="text-red-500">*</span>
              </label>
              <input
                type="number"
                required
                min={0}
                value={courseFee}
                onChange={(e) => setCourseFee(e.target.value)}
                placeholder="e.g. 25000"
                className="w-full rounded-[5px] border border-galla-line bg-galla-paper px-3 py-2 font-mono text-[13.5px] font-bold text-galla-ink"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1">
                Duration
              </label>
              <input
                type="number"
                min={1}
                required
                value={durationValue}
                onChange={(e) => setDurationValue(e.target.value)}
                className="w-full rounded-[5px] border border-galla-line bg-galla-paper px-3 py-2 font-mono text-[13px]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1">
                Unit
              </label>
              <select
                value={durationUnit}
                onChange={(e) => setDurationUnit(e.target.value as any)}
                className="w-full rounded-[5px] border border-galla-line bg-galla-paper px-2.5 py-2 text-[13px]"
              >
                <option value="days">Days</option>
                <option value="weeks">Weeks</option>
                <option value="months">Months</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1">
                Sessions
              </label>
              <input
                type="number"
                min={1}
                value={totalSessions}
                onChange={(e) => setTotalSessions(e.target.value)}
                placeholder="Optional"
                className="w-full rounded-[5px] border border-galla-line bg-galla-paper px-3 py-2 font-mono text-[13px]"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1">
              Default Tutor
            </label>
            <select
              value={defaultTutorId}
              onChange={(e) => setDefaultTutorId(e.target.value)}
              className="w-full rounded-[5px] border border-galla-line bg-galla-paper px-3 py-2 text-[13px]"
            >
              <option value="">Assign later on Batch</option>
              {tutors
                .filter((t) => t.isActive)
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} {t.specialization ? `(${t.specialization})` : ""}
                  </option>
                ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wide text-galla-ink-soft mb-1">
              Syllabus / Curriculum Highlights
            </label>
            <textarea
              rows={3}
              value={syllabus}
              onChange={(e) => setSyllabus(e.target.value)}
              placeholder="Topics covered, kit details, certification notes..."
              className="w-full rounded-[5px] border border-galla-line bg-galla-paper p-2.5 text-[12.5px] text-galla-ink focus:border-galla-teal focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-galla-line">
            <button
              type="button"
              disabled={loading}
              onClick={onClose}
              className="rounded-[5px] border border-galla-line px-4 py-2 text-[12.5px] font-medium text-galla-ink-soft hover:bg-galla-paper cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-[5px] bg-galla-teal px-4 py-2 text-[12.5px] font-semibold text-white hover:opacity-95 cursor-pointer disabled:opacity-60"
            >
              {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{courseToEdit ? "Save Changes" : "Create Course"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
