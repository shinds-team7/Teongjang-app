package com.flexable.api.budget;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;

import org.springframework.stereotype.Component;

import com.flexable.api.category.Category;
import com.flexable.api.category.CategoryGuess;
import com.flexable.api.category.CategoryRepository;
import com.flexable.api.common.TxType;
import com.flexable.api.config.AppProperties;
import com.flexable.api.transaction.Transaction;
import com.flexable.api.transaction.TransactionRepository;

/**
 * 수입일이 되면 예정 수입액을 수입 거래로 자동 기록한다(policies §11). 고정지출 자동 기록({@link FixedExpensePoster})과 같은
 * 때(오늘·내역·분석 조회 전), 같은 설정 행 잠금 안에서 부른다. 수입일마다 한 번만 기록하고, 사용자가 지워도 다시 만들지 않는다.
 */
@Component
public class IncomePoster {

	static final String TITLE = "월 수입";
	static final String MEMO = "수입일 자동 기록";
	private static final String SALARY = "급여";

	private final TransactionRepository transactions;
	private final CategoryRepository categories;
	private final Clock clock;
	private final ZoneId zone;

	public IncomePoster(TransactionRepository transactions, CategoryRepository categories, Clock clock,
			AppProperties props) {
		this.transactions = transactions;
		this.categories = categories;
		this.clock = clock;
		this.zone = props.zoneId();
	}

	/** 설정 행을 잠근 트랜잭션 안에서 부른다. */
	void post(BudgetSettings s, LocalDate today) {
		List<LocalDate> due = due(s, today);
		if (due.isEmpty()) {
			return;
		}
		Instant now = clock.instant();
		Long categoryId = null;
		for (LocalDate payday : due) {
			Instant at = payday.atStartOfDay(zone).toInstant();
			Instant next = BudgetCalculator.nextPayday(payday, s.getPayday()).atStartOfDay(zone).toInstant();
			// 이 수입일부터 다음 수입일 전까지 같은 금액의 수입을 이미 직접 기록했으면 그것을 이번 수입으로 보고 새로 만들지 않는다.
			boolean recorded = transactions.findInRange(s.getUserId(), at, next.isBefore(now) ? next : now)
				.stream()
				.anyMatch(t -> t.getType() == TxType.INCOME && t.getAmount() == s.getIncomeAmount());
			if (!recorded) {
				if (categoryId == null) {
					categoryId = category(s.getUserId());
				}
				transactions.save(new Transaction(s.getUserId(), categoryId, TxType.INCOME, s.getIncomeAmount(), TITLE,
						MEMO, at, null, now));
			}
		}
		s.markIncomePosted(due.getLast());
	}

	/**
	 * 기록할 수입일(오래된 순). 예정 수입액이 있고, 잔액 기준 날짜와 마지막으로 처리한 수입일보다 뒤이며 오늘 이전인 수입일이다.
	 * 처음(처리한 수입일 없음)에는 가장 최근 수입일 하나만 기록한다(이 기능 전의 지난달 수입을 몰아서 만들지 않는다).
	 */
	static List<LocalDate> due(BudgetSettings s, LocalDate today, ZoneId zone) {
		if (s.getIncomeAmount() <= 0) {
			return List.of();
		}
		LocalDate after = s.getBalanceAt().atZone(zone).toLocalDate();
		LocalDate latest = BudgetCalculator.previousPayday(today, s.getPayday());
		if (s.getIncomePostedOn() == null) {
			return latest.isAfter(after) ? List.of(latest) : List.of();
		}
		if (s.getIncomePostedOn().isAfter(after)) {
			after = s.getIncomePostedOn();
		}
		List<LocalDate> list = new ArrayList<>();
		// 전달 수입일이 주말·공휴일로 이번 달에 밀려 올 수 있어 한 달 앞부터 본다.
		for (YearMonth ym = YearMonth.from(after).minusMonths(1); !ym.isAfter(YearMonth.from(today)); ym = ym.plusMonths(1)) {
			LocalDate d = BudgetCalculator.incomeDayIn(ym, s.getPayday());
			if (d.isAfter(after) && !d.isAfter(today) && !list.contains(d)) {
				list.add(d);
			}
		}
		return list;
	}

	private List<LocalDate> due(BudgetSettings s, LocalDate today) {
		return due(s, today, zone);
	}

	/** 기본 "급여", 없으면 첫 수입 카테고리, 수입 카테고리가 없으면 "기타 수입"을 만든다. */
	private Long category(long userId) {
		List<Category> income = categories.findAllOrdered(userId, TxType.INCOME);
		return income.stream()
			.filter(c -> c.getName().equals(SALARY))
			.findFirst()
			.or(() -> income.stream().findFirst())
			.map(Category::getId)
			.orElseGet(() -> categories.save(new Category(userId, CategoryGuess.INCOME_FALLBACK, TxType.INCOME,
					"#98A2B3", "add-circle", false, clock.instant())).getId());
	}
}
