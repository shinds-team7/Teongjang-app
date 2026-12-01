package com.flexable.api.budget;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public final class BudgetDtos {

	static final long MAX_AMOUNT = 999_999_999_999L;

	private BudgetDtos() {
	}

	public record FixedItem(
			Long id,
			@NotBlank(message = "고정지출 이름을 입력해 주세요") @Size(max = 40, message = "이름은 40자 이하로 입력해 주세요") String name,
			@NotNull(message = "금액을 입력해 주세요") @Min(value = 1, message = "금액은 1원 이상이어야 해요") @Max(value = MAX_AMOUNT, message = "금액이 너무 커요") Long amount,
			@NotNull(message = "날짜를 골라 주세요") @Min(value = 1, message = "날짜는 1~31일 중에 골라 주세요") @Max(value = 31, message = "날짜는 1~31일 중에 골라 주세요") Integer day) {
	}

	public record ProtectedEntry(
			Long id,
			@NotBlank(message = "저축 항목 이름을 입력해 주세요") @Size(max = 40, message = "이름은 40자 이하로 입력해 주세요") String name,
			@NotNull(message = "금액을 입력해 주세요") @Min(value = 1, message = "금액은 1원 이상이어야 해요") @Max(value = MAX_AMOUNT, message = "금액이 너무 커요") Long amount) {
	}

	public record SettingsRequest(
			@NotNull(message = "현재 잔액을 입력해 주세요") @Min(value = 0, message = "잔액은 0원 이상이어야 해요") @Max(value = MAX_AMOUNT, message = "금액이 너무 커요") Long balance,
			OffsetDateTime balanceAt,
			@NotNull(message = "수입일을 골라 주세요") @Min(value = 1, message = "수입일은 1~31일 중에 골라 주세요") @Max(value = 31, message = "수입일은 1~31일 중에 골라 주세요") Integer payday,
			@NotNull(message = "예정 수입액을 입력해 주세요") @Min(value = 0, message = "수입액은 0원 이상이어야 해요") @Max(value = MAX_AMOUNT, message = "금액이 너무 커요") Long incomeAmount,
			@Min(value = 0, message = "카드 미결제액은 0원 이상이어야 해요") @Max(value = MAX_AMOUNT, message = "금액이 너무 커요") Long cardUnpaid,
			@Size(max = 30, message = "고정지출은 30개까지 등록할 수 있어요") List<@Valid FixedItem> fixedExpenses,
			@Size(max = 30, message = "매달 저축할 돈은 30개까지 등록할 수 있어요") List<@Valid ProtectedEntry> protectedItems,
			@Min(value = 0, message = "모아둔 돈은 0원 이상이어야 해요") @Max(value = MAX_AMOUNT, message = "금액이 너무 커요") Long seedBase) {
	}

	public record IncomeSettingsRequest(
            @NotNull @Min(0) @Max(MAX_AMOUNT) Long incomeAmount,
            @NotNull @Min(1) @Max(31) Integer payday,
            @NotNull @Min(0) @Max(MAX_AMOUNT) Long expectedIncomeAmount,
            @NotNull @Min(1) @Max(31) Integer expectedPayday) { }

	public record SettingsResponse(long balance, OffsetDateTime balanceAt, int payday, long incomeAmount,
			long cardUnpaid, List<FixedItem> fixedExpenses, List<ProtectedEntry> protectedItems, long seedBase,
			OffsetDateTime updatedAt) {
	}

	/** 반영할 주기. payday는 주기가 끝난 다음 날(수입일). goalAmount=매달 저축할 돈, allAmount=그 주기 끝 기준 남은 돈 전부 */
	public record SeedMoneyPending(LocalDate cycleEnd, LocalDate payday, long goalAmount, long allAmount) {
	}

	public record SeedMoneyEntryItem(LocalDate cycleEnd, SeedMoneyEntry.Choice choice, long amount,
			OffsetDateTime createdAt) {
	}

	/** movable: 지금 예산에서 시드머니로 바로 보낼 수 있는 최대 금액(남은 생활비, 0 이상) */
	public record SeedMoneyResponse(long base, long saved, long total, long monthlyGoal, long movable,
			SeedMoneyPending pending, List<SeedMoneyEntryItem> entries) {
	}

	/** 지금 예산에서 시드머니로 바로 옮길 금액 */
	public record SeedTransferRequest(
			@NotNull(message = "금액을 입력해 주세요") @Min(value = 1, message = "1원 이상 입력해 주세요") @Max(value = MAX_AMOUNT, message = "금액이 너무 커요") Long amount) {
	}

	/** 고칠 모아둔 돈(seedBase) */
	public record SeedBaseRequest(
			@NotNull(message = "금액을 입력해 주세요") @Min(value = 0, message = "금액은 0원 이상이어야 해요") @Max(value = MAX_AMOUNT, message = "금액이 너무 커요") Long base) {
	}

	public record SeedTotalRequest(
			@NotNull(message = "금액을 입력해 주세요") @Min(value = 0, message = "금액은 0원 이상이어야 해요") @Max(value = MAX_AMOUNT, message = "금액이 너무 커요") Long total) {
	}

	public record SeedMoneyRequest(
			@NotNull(message = "반영할 주기를 확인해 주세요") LocalDate cycleEnd,
			@NotNull(message = "반영 방법을 골라 주세요") SeedMoneyEntry.Choice choice,
			@Min(value = 0, message = "금액은 0원 이상이어야 해요") @Max(value = MAX_AMOUNT, message = "금액이 너무 커요") Long amount) {
	}

	/** 웹 연동으로 넘기는 시드머니. 반영 대기 정보는 넣지 않는다. */
	/** 웹에서 고친 시드머니 총액(PUT /internal/v1/web-links/{linkId}/seed-money). */
	public record WebSeedMoneyUpdate(
			@NotNull(message = "금액을 입력해 주세요") @Min(value = 0, message = "금액은 0원 이상이어야 해요") @Max(value = MAX_AMOUNT, message = "금액이 너무 커요") Long total) {
	}

	public record WebSeedMoney(long total, long base, long monthlyGoal, SeedMoneyEntryItem lastEntry,
			OffsetDateTime updatedAt, LocalDate startedOn, List<WebSeedMoneyEntry> entries) {
	}

	/** 조회 시점의 base를 기준으로 주기순 누적한 확정 기록. */
	public record WebSeedMoneyEntry(LocalDate cycleEnd, SeedMoneyEntry.Choice choice, long amount,
			long totalAfter, OffsetDateTime createdAt) {
	}

	/** preset이 CUSTOM이면 weights(월~일 7개, 5~30)가 필요하고, 다른 프리셋이면 서버가 채운다. */
	public record DayWeightsRequest(
			@NotNull(message = "배분 방법을 골라 주세요") DayWeights.Preset preset,
			@Size(min = 7, max = 7, message = "요일 7개의 비중이 필요해요") List<@NotNull(message = "비중을 입력해 주세요") @Min(value = DayWeights.MIN, message = "비중은 5~30 사이로 정해 주세요") @Max(value = DayWeights.MAX, message = "비중은 5~30 사이로 정해 주세요") Integer> weights) {
	}

	/** weights가 null이면 그 프리셋을 지금 쓸 수 없다(내 기록 기준의 기록 부족). */
	public record DayPresetItem(DayWeights.Preset id, List<Integer> weights) {
	}

	/** 내 기록 기준을 낸 기간. days·weekdays가 minDays·minWeekdays 이상이어야 쓸 수 있다. */
	public record DayRecordInfo(LocalDate from, LocalDate to, int days, int weekdays, int minDays, int minWeekdays) {
	}

	public record DayWeightsResponse(DayWeights.Preset preset, List<Integer> weights, int min, int max,
			List<DayPresetItem> presets, DayRecordInfo record) {
	}

	/** 수입일 확인(policies §11). 확인할 수입일이 없으면 pending이 null. */
	public record IncomeResponse(IncomePending pending) {
	}

	public record IncomePending(LocalDate payday, long amount) {
	}

	/** record=true면 amount(없으면 예정 수입액)를 그 수입일의 수입 거래로 기록, false면 기록 없이 건너뛴다. */
	public record IncomeAnswerRequest(@NotNull(message = "수입일이 필요해요") LocalDate payday,
			@NotNull(message = "기록할지 골라 주세요") Boolean record,
			@Min(value = 1, message = "금액은 1원 이상이어야 해요") @Max(value = MAX_AMOUNT, message = "금액이 너무 커요") Long amount) {
	}

	/** 예정 지출이 있는 날짜의 하루 예산(몫 + 예정 금액). */
	public record DayPlan(LocalDate date, long planned, long budget) {
	}

	public record TodayResponse(LocalDate date, LocalDate nextPayday, int daysLeft, long estimatedBalance,
			long reservedFixed, long cardUnpaid, long protectedTotal, long remaining, long todaySpent,
			long dailyBudget, long todayAvailable, long shortage, long weekSpent, int weekDaysLeft, long weekAvailable,
			LocalDate cycleStart, boolean hasTransactions, DayWeights.Preset dayPreset, List<Long> dayBudgets,
			long reservedPlanned, List<DayPlan> dayPlans, int characterPoints, int characterDelta) {

		TodayResponse withCharacter(CharacterScore.Result c) {
			return new TodayResponse(date, nextPayday, daysLeft, estimatedBalance, reservedFixed, cardUnpaid,
					protectedTotal, remaining, todaySpent, dailyBudget, todayAvailable, shortage, weekSpent, weekDaysLeft,
					weekAvailable, cycleStart, hasTransactions, dayPreset, dayBudgets, reservedPlanned, dayPlans, c.points(),
					c.delta());
		}
	}
}
