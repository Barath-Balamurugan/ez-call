package com.ezcall.onetoone;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertSame;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class ProfilePhotoUtilsTest {
    @Test
    public void ordinaryPhotosAreSentUnchanged() {
        String photo = "a".repeat(100_000);

        assertSame(photo, ProfilePhotoUtils.forIntent(photo));
    }

    @Test
    public void missingPhotosStayEmpty() {
        assertEquals("", ProfilePhotoUtils.forIntent(null));
        assertEquals("", ProfilePhotoUtils.forIntent("  "));
    }

    @Test
    public void photoThatCrashedCallsIsTooLargeForAnIntent() {
        // Length of the iPhone profile photo that crashed Android on 2027-01-02.
        assertFalse(ProfilePhotoUtils.fitsInIntent("a".repeat(508_876)));
    }

    @Test
    public void largestAllowedPhotoStaysWellUnderTheIntentLimit() {
        int limit = 150_000;

        assertTrue(ProfilePhotoUtils.fitsInIntent("a".repeat(limit)));
        assertFalse(ProfilePhotoUtils.fitsInIntent("a".repeat(limit + 1)));
        assertTrue(limit * 2 < 1_000_000 / 2);
    }
}
