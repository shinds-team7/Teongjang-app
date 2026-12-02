package com.flexable.api.budget;

import java.time.Instant;
import java.time.LocalDate;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "budget_settings")
public class BudgetSettings {

	@Id
	@Column(name = "user_id")
	private Long userId;

	@Column(nullable = false)
	private long balance;

	@Column(name = "balance_at", nullable = false)
	private Instant balanceAt;

	@Column(nullable = false)
	private int payday;

	@Column(name = "income_amount", nullable = false)
	private long incomeAmount;

	@Column(name = "card_unpaid", nullable = false)
	private long cardUnpaid;

	@Column(name = "updated_at", nullable = false)
	private Instant updatedAt;

	/** 가입 때 입력한 모아둔 돈(생활비 통장과 별도). 시드머니 = 이 값 + 주기마다 옮긴 돈. */
	@Column(name = "seed_base", nullable = false)
	private long seedBase;

	/** 고정지출 자동 기록 도입 전에 설정한 사용자만 값이 있다. 이 시각 이전 날짜는 자동 기록하지 않는다. */
	@Column(name = "fixed_posting_since")
	private Instant fixedPostingSince;

	/** 요일별 비중을 고른 프리셋(DayWeights.Preset)과 월~일 비중("14,14,…") */
	@Column(name = "day_preset", nullable = false)
	private String dayPreset = DayWeights.Preset.EVEN.name();

	@Column(name = "day_weights", nullable = false)
	private String dayWeights = DayWeights.encode(DayWeights.EVEN);

	/** 새로 RECORD를 고른 주에는 선택 시점 비중을 유지하고 다음 월요일부터 갱신한다. */
	@Column(name = "day_weights_chosen_at")
	private Instant dayWeightsChosenAt;

	/** 예정 수입 자동 기록을 마친 마지막 수입일(policies §11). 이 날짜까지는 다시 기록하지 않는다. */
	@Column(name = "income_posted_on")
	private LocalDate incomePostedOn;

	protected BudgetSettings() {
	}

	public BudgetSettings(Long userId) {
		this.userId = userId;
	}

	public void apply(long balance, Instant balanceAt, int payday, long incomeAmount, long cardUnpaid, Instant now) {
		this.balance = balance;
		this.balanceAt = balanceAt;
		this.payday = payday;
		this.incomeAmount = incomeAmount;
		this.cardUnpaid = cardUnpaid;
		this.updatedAt = now;
	}

    public void changeIncome(long amount, int payday, Instant now, LocalDate today) {
        if (payday != this.payday) {
            // 수입일을 바꾼 날까지의 새 수입일은 거슬러 올라가 기록하지 않는다(policies §11).
            this.incomePostedOn = today;
        }
        this.incomeAmount = amount;
        this.payday = payday;
        this.updatedAt = now;
    }

	public void applySeedBase(long seedBase) {
		this.seedBase = seedBase;
	}

	/** 웹에서 시드머니 총액을 고쳤을 때. 웹이 바뀐 값을 알아보도록 updatedAt도 바꾼다. */
	public void changeSeedBase(long seedBase, Instant now) {
		this.seedBase = seedBase;
		this.updatedAt = now;
	}

	/** 요일별 비중만 바꾼다. 웹 연동에 넘기는 값이 아니라 updatedAt은 그대로 둔다. */
	public void applyDays(DayWeights.Setting days, Instant now) {
		this.dayPreset = days.preset().name();
		this.dayWeights = DayWeights.encode(days.weights());
		this.dayWeightsChosenAt = now;
	}

	public LocalDate getIncomePostedOn() {
		return incomePostedOn;
	}

	/** 이 수입일까지 예정 수입을 기록했다. 웹 연동에 넘기는 값이 아니라 updatedAt은 그대로 둔다. */
	public void markIncomePosted(LocalDate payday) {
		this.incomePostedOn = payday;
	}

	public Instant getDayWeightsChosenAt() {
		return dayWeightsChosenAt;
	}

	public DayWeights.Setting getDays() {
		return new DayWeights.Setting(DayWeights.Preset.valueOf(dayPreset), DayWeights.decode(dayWeights));
	}

	public long getSeedBase() {
		return seedBase;
	}

	public Long getUserId() {
		return userId;
	}

	public long getBalance() {
		return balance;
	}

	public Instant getBalanceAt() {
		return balanceAt;
	}

	public int getPayday() {
		return payday;
	}

	public long getIncomeAmount() {
		return incomeAmount;
	}

	public long getCardUnpaid() {
		return cardUnpaid;
	}

	public Instant getUpdatedAt() {
		return updatedAt;
	}

	public Instant getFixedPostingSince() {
		return fixedPostingSince;
	}
}
