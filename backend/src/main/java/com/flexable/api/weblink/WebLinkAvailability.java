package com.flexable.api.weblink;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import com.flexable.api.common.ApiException;
import com.flexable.api.common.ErrorCode;

@Component
public class WebLinkAvailability {
	private final boolean retired;

	public WebLinkAvailability(@Value("${app.web-link.retired:false}") boolean retired) {
		this.retired = retired;
	}

	public void requireActive() {
		if (retired) {
			throw new ApiException(ErrorCode.WEB_LINK_RETIRED);
		}
	}
}
